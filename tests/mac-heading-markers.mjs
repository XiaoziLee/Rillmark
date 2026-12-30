import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,a,b=a)=>p.evaluate(({text,a,b})=>{
    state.inline=true;loadFile({name:'River.md',text});
    if(a!=null)draw(a,b);
  },{text,a,b});
  const expect=async(text,start,end=start,changed=true)=>{
    assert.deepEqual(await f.evaluate(el=>[state.text,active.start+el.selectionStart,
      active.start+el.selectionEnd,el===document.activeElement,dirty]),[text,start,end,true,changed]);
  };
  const live=q('.inline-sheet.mac-structured');
  for(const [prefix,suffix,tag] of [['','\n====','h1'],['','\n  ----','h2'],['### ',' ###','h3']]){
    const before='🌱\n\n',after='\n\n沿岸',body='波🌊浪',title=prefix+body+suffix,raw=before+title+after;
    const start=before.length+prefix.length,end=start+body.length;
    await open(raw);
    const el=q('#paper '+tag).first(),height=(await el.boundingBox()).height;
    await el.click();
    assert.equal(await live.textContent(),body);
    assert.ok(Math.abs((await live.locator(tag).boundingBox()).height-height)<1);
    await k.press('Meta+ArrowRight');await expect(raw,end,end,false);
    await k.press('ArrowRight');await expect(raw,before.length+title.length+2,before.length+title.length+2,false);
    await k.press('ArrowLeft');await expect(raw,end,end,false);
    await k.insertText('声');await expect(before+prefix+body+'声'+suffix+after,end+1);
    assert.equal(await live.textContent(),body+'声');
    await k.press('Meta+z');await expect(raw,end,end,false);
    await k.press('Enter');await expect(before+title+'\n\n'+after,before.length+title.length+2);
    await k.insertText('新段');await expect(before+title+'\n\n新段'+after,before.length+title.length+4);
    await open(raw,start+3);
    await k.press('Enter');
    const split=before+prefix+'波🌊'+suffix+'\n\n'+prefix+'浪'+suffix+after;
    const to=start+3+suffix.length+2+prefix.length;
    await expect(split,to);
    assert.deepEqual(await q('#paper '+tag).allTextContents(),['波🌊','浪']);
    await k.press('Meta+z');await expect(raw,start+3,start+3,false);
    await k.press('Meta+Shift+z');await expect(split,to);
    await open(raw,start);
    await k.press('Meta+Shift+ArrowRight');await expect(raw,start,end,false);
    assert.equal(await live.textContent(),body);
    await k.press('Meta+ArrowLeft');await expect(raw,start,start,false);
    await k.press('Backspace');await expect(before+body+after,before.length);
    await k.press('Meta+z');await expect(raw,start,start,false);
    await f.evaluate((el,prefix)=>el.setSelectionRange(prefix+1,prefix+3,'backward'),prefix.length);
    await k.press('Meta+4');
    await expect(before+'#### '+body+(prefix?suffix:'')+after,before.length+6,before.length+8);
    assert.equal(await f.evaluate(el=>el.selectionDirection),'backward');
    await k.press('Meta+0');await expect(before+body+after,before.length+1,before.length+3);
    await k.press('Meta+z');await k.press('Meta+z');
    await expect(raw,start+1,start+3,false);
    assert.equal(await f.evaluate(el=>el.selectionDirection),'backward');
  }
  const mixed='\ufeff前文\r\n河🌊\n----\r\n\r\n尾\r';
  await open('### River ###',9);
  await k.press('Space');await expect('### River  ###',10);
  assert.equal(await live.textContent(),'River ');
  await k.type('blue');
  assert.equal(await live.textContent(),'River blue');
  await k.press('Meta+ArrowLeft');await k.press('Meta+Shift+ArrowRight');
  await expect('### River blue ###',4,14);
  await open(mixed,4);await k.press('Meta+=');
  assert.equal(await p.evaluate(()=>serialized()),mixed.replace('----','===='));
  await k.press('Meta+z');await k.press('Meta+-');
  assert.equal(await p.evaluate(()=>serialized()),mixed.replace('河🌊\n----','### 河🌊'));
  await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),mixed);
  await open('**River** $x^2$\n----',10);
  assert.equal(await live.locator('strong').textContent(),'River');
  assert.equal(await live.locator('math').count(),1);
  await k.press('Meta+/');assert.equal(await f.inputValue(),'**River** $x^2$\n----');
  for(const text of ['## C#','## #tag','## a###']){
    await open(text,3);
    assert.equal(await live.textContent(),text.slice(3));
  }
});
console.log('Mac title markers hide during editing, survive Return and undo, and follow level changes with the selected text');
