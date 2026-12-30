import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const sheet=q('.inline-sheet'),icons=sheet.locator('.inline-alias');
  const line='雨 :smile::woman_technologist: 山口 :joy:！',doc='\ufeff'+line+'\r\n\r\nAfter.\n';
  const alias=':woman_technologist:',start=line.indexOf(alias),end=start+alias.length;
  const open=(text,at=0)=>p.evaluate(({text,at})=>{
    loadFile({name:'Hill.md',text});draw(at);
  },{text,at});
  const stateNow=()=>p.evaluate(()=>[serialized(),dirty]);
  await open(doc,line.indexOf('口'));
  assert.deepEqual(await icons.allTextContents(),['😄','👩‍💻','😂']);
  await k.insertText('路');
  assert.equal(await sheet.textContent(),'雨 😄👩‍💻 山路口 😂！');
  await k.press('Meta+z');assert.deepEqual(await stateNow(),[doc,false]);
  await icons.nth(1).click();
  assert.equal(await f.evaluate(el=>el.selectionStart),end-1);
  assert.equal(await sheet.textContent(),'雨 😄'+alias+' 山口 😂！');
  await k.press('ArrowRight');
  await icons.nth(2).waitFor();
  assert.equal(await f.evaluate(el=>el.selectionStart),end);
  const point=async x=>icons.nth(1).evaluate((el,x)=>{
    const b=el.getBoundingClientRect();return [b.left+x*b.width,b.top+b.height/2];
  },x);
  const a=await point(.9),b=await point(.1);
  await p.mouse.move(...a);await p.mouse.down();await p.mouse.move(...b,{steps:5});await p.mouse.up();
  const selected=()=>f.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]);
  assert.deepEqual(await selected(),[start,end,'backward']);
  assert.equal(await sheet.locator('.mac-text-selection').textContent(),'👩‍💻');
  await k.press('Backspace');
  const edit=doc.replace(alias,'');
  assert.deepEqual(await stateNow(),[edit,true]);
  await k.press('Meta+z');assert.deepEqual(await stateNow(),[doc,false]);
  assert.deepEqual(await selected(),[start,end,'backward']);
  await k.press('Meta+Shift+z');await k.press('Meta+s');
  assert.equal(await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1).text),edit);
  for(const text of ['🌧 :unknown_991: rain','https://example.test/:smile:','12:30:42','abc:smile:', '\x60:smile:\x60']){
    await open(text);
    assert.deepEqual(await icons.allTextContents(),[]);
    assert.deepEqual(await stateNow(),[text,false]);
  }
  await p.evaluate(()=>{syntaxFeatures.emoji=false});
  await open(line);
  assert.equal(await sheet.count(),0);
  assert.equal(await f.inputValue(),line);
  await p.evaluate(()=>{syntaxFeatures.emoji=true;localInline.schedule()});
  await icons.nth(2).waitFor();
  await k.press('Meta+/');
  assert.equal(await icons.count(),0);
  assert.equal(await f.inputValue(),line);

  await p.evaluate(async text=>{
    if(state.raw)document.querySelector('#source').click();
    await webOpen(new File([text,'\n\n','Long note\n\n'.repeat(215000)],'Hill.md'));
    draw(1);
  },line);
  assert.equal(await p.evaluate(()=>!!state.large),true);
  assert.deepEqual(await icons.allTextContents(),['😄','👩‍💻','😂']);
  await k.insertText('后');
  assert.equal(await f.inputValue(),line.replace('雨','雨后'));
  await k.press('Meta+z');await icons.nth(2).waitFor();
  assert.deepEqual(await p.evaluate(()=>[active.field.value,dirty]),[line,false]);
});
console.log('Mac keeps standalone and adjacent aliases mapped through clicks, reverse deletion, save and paged undo');
