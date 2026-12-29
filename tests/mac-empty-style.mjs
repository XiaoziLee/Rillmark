import {smartTab} from './helpers/smart-tab.mjs';
import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(smartTab);
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:raw=>sent.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text='',at=text.length)=>p.evaluate(({text,at})=>{
    loadFile({text,name:'光.md'});draw(at);window.sent.length=0;window.owner=active.field;
  },{text,at});
  const check=async(text,at,changed=false)=>{
    assert.deepEqual(await f.evaluate(el=>[state.text,active.start+el.selectionStart,active.start+el.selectionEnd,dirty]),
      [text,at,at,changed],text);
  };
  const hints=()=>q('.mac-style-hint').evaluateAll(list=>list.map(el=>el.dataset.marker));
  const menu=command=>p.evaluate(command=>rillNative({type:'menu',command}),command);
  for(const [action,key,left,right] of [
    ['bold','Meta+b','**','**'],['italic','Meta+i','*','*'],['strike','Meta+Shift+x','~~','~~'],
    ['code','Meta+Shift+Backquote','\x60','\x60'],['underline','Meta+u','<u>','</u>'],
    ['inlineMath',null,'$','$'],['mark','Meta+Shift+h','<mark>','</mark>']
  ]){
    const command=()=>key?k.press(key):menu(action);
    await open();await command();await check('',0);
    assert.deepEqual(await hints(),[left,right]);
    await k.press('Tab');await check('',0);assert.deepEqual(await hints(),[]);
    await command();await command();await check('',0);assert.deepEqual(await hints(),[]);
    const source='### 🌅 观察 ，',at=source.length-1;
    await open(source,at);await command();await check(source,at);
    const word=action==='inlineMath'?'x^2':'晨光',wrapped=source.slice(0,at)+left+word+right+'，';
    await k.insertText(word);await check(wrapped,at+left.length+word.length,true);
    assert.ok(await p.evaluate(()=>window.owner===active.field));
    await k.press('Tab');await check(wrapped,wrapped.length-1,true);
    await k.insertText('后');await check(wrapped.slice(0,-1)+'后，',wrapped.length,true);
    await k.press('Meta+z');await check(wrapped,wrapped.length-1,true);
    await k.press('Meta+z');await check(source,at);
    await k.press('Meta+Shift+z');await check(wrapped,at+left.length+word.length,true);
  }
  await open('普通文。');
  for(const key of ['Escape','Backspace','Delete','Shift+Tab']){
    await k.press('Meta+b');await k.press(key);await check('普通文。',4);
  }
  await k.press('Meta+b');await k.press('Meta+s');
  assert.equal(await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1)?.text),'普通文。');
  for(const source of ['****','____','~~~~','$$','<u></u>']){
    await open(source,Math.floor(source.length/2));await k.press('Tab');
    const body=await p.evaluate(()=>state.text);
    for(const symbol of new Set(source))assert.equal(body.split(symbol).length,source.split(symbol).length);
  }
  await open('今天。');await k.press('Meta+b');await k.insertText('暖');await k.press('Meta+b');
  await k.insertText('。');await check('今天。暖。',5,true);
  await open('昨。');await k.press('Meta+b');await k.press('ArrowLeft');await k.insertText('甲');
  await check('昨甲。',2,true);
});
console.log('Mac empty formatting is a visual hint until committed input, with exact save, undo and redo');
