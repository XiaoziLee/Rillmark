import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const body='文🌏\n\n'+('a'.repeat(36)+'\n\n').repeat(2600)+'b'.repeat(3591);
  assert.equal(Buffer.byteLength(body),100*1024);
  const raw='\ufeff'+body.replaceAll('\n','\r\n');
  const wait=value=>p.waitForFunction(v=>document.querySelector('#count').textContent===v,value);
  const initial=await p.evaluate(text=>{
    window.samples=0;
    const encode=TextEncoder.prototype.encode;
    TextEncoder.prototype.encode=function(input){
      if(input?.length>100000&&input===state.text)samples++;
      return encode.call(this,input);
    };
    loadFile({name:'字节.md',text});
    return [state.dense,document.querySelector('#count').textContent,samples];
  },raw);
  assert.deepEqual(initial,[true,'100 KiB',1]);
  await q('#paper p').first().click();
  const insert=()=>f.evaluate(el=>{
    el.setSelectionRange(0,0);
    for(const c of '新内容'){
      el.setRangeText(c,el.selectionStart,el.selectionEnd,'end');
      el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:c}));
      documentStats.schedule();
    }
    return samples;
  });
  assert.equal(await insert(),1);
  await wait('101 KiB');
  await f.evaluate(el=>el.setSelectionRange(0,3));
  await wait('选中 3 字');
  await f.evaluate(el=>el.setSelectionRange(0,0));
  await wait('101 KiB');
  assert.equal(await p.evaluate(()=>samples),2);
  await q('#count').click();
  await q('#stats-scan').click();
  await q('#stats-scan').waitFor({state:'hidden'});
  const expected=raw.replace('文','新内容文');
  assert.match(await q('#stats-summary').textContent(),new RegExp(Buffer.byteLength(expected).toLocaleString('zh-CN')+' 字节'));
  await k.press('Escape');
  await k.press('Control+z');
  await wait('100 KiB');
  assert.equal(await p.evaluate(()=>serialized()),raw);
  await insert();
  await p.evaluate(()=>loadFile({name:'切换.md',text:'下一篇'}));
  await p.waitForTimeout(240);
  assert.equal(await q('#count').textContent(),'3 字');
});
console.log('Large in-memory text size is immediate on open, batched while typing and isolated across selections and files');
