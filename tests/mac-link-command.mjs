import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,a,b=a)=>p.evaluate(({text,a,b})=>{
    rillNative({type:'opened',text,name:'链接.md',documentId:78});draw(a,b);
    if(a!==b)active.field.setSelectionRange(a,b,'backward');
  },{text,a,b});
  const check=async(text,a,b=a)=>{
    assert.deepEqual(await f.evaluate(t=>[serialized(),active.start+t.selectionStart,active.start+t.selectionEnd]),[text,a,b]);
    if(a!==b)assert.equal(await f.evaluate(t=>t.selectionDirection),'backward');
  };
  await open('观察 sunrise',8);
  await k.press('Meta+k');await check('观察 [sunrise]()',9);
  await k.insertText('乙');await check('观察 [sunri乙se]()',10);
  await k.press('Meta+z');await check('观察 [sunrise]()',9);
  await k.press('Meta+z');await check('观察 sunrise',8);
  await k.press('Meta+Shift+z');await check('观察 [sunrise]()',9);
  await k.press('Meta+k');await check('观察 sunrise',8);

  await open('观察 sunrise',6,10);
  await k.press('Meta+k');await check('观察 sun[rise]()',7,11);
  await k.press('Meta+z');await check('观察 sunrise',6,10);
  await k.press('Meta+Shift+z');await check('观察 sun[rise]()',7,11);
  await k.insertText('地址');await check('观察 sun[地址]()',9);

  const prefix='\ufeff这里。',tail='\r\n\r\n下文\n';
  await open(prefix+tail,3);
  await k.press('Meta+k');await check(prefix+'[]()'+tail,4);
  await k.insertText('图片');
  await k.press('ArrowRight');await k.press('ArrowRight');
  await k.insertText('./湖.jpg');
  const saved=prefix+'[图片](./湖.jpg)'+tail;
  await check(saved,15);
  await k.press('Meta+s');
  assert.equal(await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1)?.text),saved);
  await open(saved,5);
  await k.press('Meta+k');await check(prefix+'图片'+tail,4);
  await k.press('Meta+z');await check(saved,5);
  await k.press('Meta+Shift+z');await check(prefix+'图片'+tail,4);
  await k.insertText('新');await check(prefix+'图新片'+tail,5);
  for(const [text,at] of [['前 \x60abc\x60',4],['前 [图](./图.jpg)',8],['内容 ![图](a)',5]]){
    await open(text,at);await k.press('Meta+k');
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }
});
console.log('Mac links keep the label caret and undo selection, preserve mixed endings and skip literal spans');
