import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,pos)=>p.evaluate(({text,pos})=>{loadFile({name:'换段.md',text});draw(pos)},{text,pos});
  const check=async(text,at,changed=true)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),el.selectionStart,el.selectionEnd,el===document.activeElement,dirty]),[text,at,at,true,changed]);
  const label=q('.mac-structured h3');
  const before='开篇\n\n',after='\n\n结尾';
  for(let level=1;level<=6;level++){
    const prefix='#'.repeat(level)+' ',source=before+prefix+'晨🌅与晚霞'+after;
    const at=prefix.length+3;
    await open(source,before.length+at);
    const key=level%2?'Enter':'Shift+Enter';
    await k.press(key);
    const split=before+prefix+'晨🌅\n\n'+prefix+'与晚霞'+after;
    await check(split,prefix.length);
    assert.equal(await q('#paper h'+level).count(),2);
    await k.press('Meta+z');await check(source,at,false);
    await k.press('Meta+Shift+z');await check(split,prefix.length);
  }
  await open('### 光与影\n\n第一段',4);
  await k.press('Enter');
  await check('\n\n### 光与影\n\n第一段',4);
  await k.insertText('前言');assert.equal(await label.textContent(),'前言光与影');
  await k.press('ArrowUp');await k.insertText('开篇');
  await check('开篇\n\n### 前言光与影\n\n第一段',2);
  await k.press('ArrowDown');await k.press('Meta+ArrowRight');await k.press('Shift+Enter');
  await k.insertText('尾巴');await check('开篇\n\n### 前言光与影\n\n尾巴\n\n第一段',2);

  // A newly typed marker, still in its initial paragraph, splits to prose.
  await open('',0);await k.type('### ');await k.insertText('光与影');
  await k.press('ArrowLeft');await k.press('Enter');await k.insertText('倒');
  await check('### 光与\n\n倒影',1);
  assert.equal(await label.count(),0);
  await open('### 晨光与晚霞',7);await k.press('Shift+ArrowLeft');await k.press('Enter');
  await check('### 晨光\n\n### 晚霞',4);
  await k.press('Meta+z');
  assert.deepEqual(await f.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,el.selectionDirection,dirty]),
    ['### 晨光与晚霞',6,7,'backward',false]);
  await k.press('Meta+Shift+z');await check('### 晨光\n\n### 晚霞',4);
  const compact='🌟\n### 题\n尾段';
  await open(compact,7);await k.press('Enter');
  await check('🌟\n\n\n\n### 题\n尾段',4);
  await k.press('ArrowUp');await k.insertText('新');
  await check('🌟\n\n新\n\n### 题\n尾段',1);
  await open(compact,8);await k.press('Enter');await k.insertText('后');
  await check('🌟\n### 题\n\n后\n\n尾段',1);
  await open('### 光\n',5);await k.press('Enter');await k.insertText('影');
  await check('### 光\n\n影\n',1);
  const mixed='\ufeff开头\r\n\r\n### 晨光与晚霞\n\n尾段\r';
  await open(mixed,10);await k.press('Enter');await k.press('Meta+z');
  await check(mixed,6,false);
  await f.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',
    {key:'Enter',bubbles:true,cancelable:true,isComposing:true})));
  await check(mixed,6,false);

  const head='\ufeff### 光🌃与影\r\n\r\n';
  await p.evaluate(async head=>{await webOpen(new File([head,'长稿正文。\n\n'.repeat(180000)],'分段.md'))},head);
  assert.ok(await p.evaluate(()=>state.large));
  await q('#paper h3').first().click();
  await f.evaluate(el=>el.setSelectionRange(7,7));await k.press('Enter');
  const raw=()=>p.evaluate(()=>flow.store.pieces[0].raw.slice(0,90));
  assert.ok((await raw()).startsWith('\ufeff### 光🌃\r\n\r\n### 与影\r\n\r\n长稿正文。'));
  await k.press('Meta+z');await p.waitForFunction(()=>!dirty&&!!active?.field);
  assert.ok((await raw()).startsWith(head+'长稿正文。'));
  assert.equal(await f.evaluate(el=>el.selectionStart),7);
  await k.press('Meta+Shift+z');await p.waitForFunction(()=>dirty&&!!active?.field);
  assert.equal(await f.evaluate(el=>el.selectionStart),4);
  assert.equal(await f.inputValue(),'### 与影');
});
console.log('Mac Return distinguishes new headings from revisited ones and preserves selection, compact separators and IME');
