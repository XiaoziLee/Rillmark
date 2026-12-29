import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.calls=[];
    window.showSaveFilePicker=async options=>{
      calls.push(options.suggestedName);
      if(mode==='cancel')throw new DOMException('cancel','AbortError');
      if(mode==='permission')throw new DOMException('permission','NotAllowedError');
      const parts=[];
      let committed=false,reads=0;
      return {name:'副本.md',async getFile(){
        reads++;
        let data=committed?window.written:new Blob();
        if(mode==='existing'||mode==='changed'&&reads===2)data=new Blob(['已有']);
        if(mode==='bad'&&committed)data=new Blob([data.slice(0,data.size-1),'!']);
        if(mode==='short'&&committed)data=data.slice(1);
        return new File([data],'副本.md',{lastModified:123});
      },async createWritable({mode:lock}){
        calls.push(lock);
        return {async write(blob){
          calls.push(blob.size??blob.byteLength);
          if(window.mode==='fail')throw Error('空间不足');
          if(window.mode==='hold'&&!parts.length)await new Promise(ok=>window.resumeCopy=ok);
          if(window.mode==='stop')document.querySelector('#web-copy button').click();
          parts.push(blob);
        },async abort(){calls.push('abort')},async close(){
          calls.push('close');
          if(mode==='close')throw Error('commit failed');
          committed=true;window.written=new Blob(parts);
        }};
      }};
    };
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const base='\ufeff原文\r\n\r\n保留\r混合\n';
  await p.evaluate(text=>{loadFile({name:'短稿.md',text});draw(2)},base);
  await k.insertText('🪐');
  const expected=base.replace('原文','原文🪐');
  const begin=async mode=>{
    await p.evaluate(value=>{window.mode=value;calls.length=0;window.written=null;window.resumeCopy=null},mode);
    if(mode==='ok'){
      await q('#export').click();await q('#save-markdown-copy').click();
    }else await k.press('Control+Shift+s');
  };
  const finish=async()=>{
    await p.waitForFunction(()=>!webCopy.busy&&calls.length>0);
    return p.evaluate(()=>[calls,document.querySelector('#toast').textContent,dirty,!!document.querySelector('#web-copy')]);
  };
  for(const [mode,description,events] of [
    ['cancel',/已取消/,[]],['existing',/已有内容/,[]],['permission',/未允许/,[]],
    ['fail',/空间不足/,['abort']],['stop',/已取消/,['abort']],['changed',/已变化/,['abort']],
    ['close',/未确认/,['close','abort']],['bad',/校验失败.*字节不符/,['close']],
    ['short',/校验失败.*长度不符/,['close']],['ok',/已逐字节校验.*原稿仍有未保存/,['close']]]){
    await begin(mode);
    const [calls,message,dirty,visible]=await finish();
    assert.match(message,description);assert.equal(dirty,true);assert.equal(visible,false);
    assert.equal(calls[0],'短稿-副本.md');
    assert.deepEqual(calls.slice(1),events.length?['exclusive',Buffer.byteLength(expected),...events]:[]);
    assert.equal(await p.evaluate(()=>serialized()),expected);
  }
  const bytes=()=>p.evaluate(async()=>Array.from(new Uint8Array(await written.arrayBuffer())));
  assert.deepEqual(await bytes(),[...Buffer.from(expected)]);
  await f.focus();await k.press('Control+z');
  assert.ok(await p.evaluate(raw=>serialized()===raw&&!dirty,base));
  // Hold a real large manuscript snapshot, edit further, then release it.
  const large='\ufeff甲\r\n\r\n'+'字🪐\r\n\n'.repeat(280000)+'末';
  await p.evaluate(async raw=>webOpen(new File([raw],'长稿.md')),large);
  await k.press('Control+Home');await f.waitFor();
  await k.insertText('前');
  await begin('hold');await p.waitForFunction(()=>!!window.resumeCopy);
  assert.ok(await f.isEditable());
  await k.insertText('后');
  await p.evaluate(()=>resumeCopy());
  const [log,msg]=await finish();
  assert.match(msg,/后续编辑未写入/);
  assert.equal(log.at(-1),'close');
  const chunks=log.slice(2,-1);
  assert.ok(chunks.length>3&&chunks.every(n=>n>0&&n<=512*1024));
  assert.ok(await p.evaluate(async raw=>{
    const a=new Uint8Array(await written.arrayBuffer()),b=new TextEncoder().encode(raw);
    return a.length===b.length&&a.every((n,i)=>n===b[i])&&dirty&&pageEdits.get(0).text.startsWith('\ufeff前后甲');
  },large.replace('甲','前甲')));
  await begin('hold');await p.waitForFunction(()=>!!window.resumeCopy);
  await p.evaluate(()=>{loadFile({name:'新稿.md',text:''});resumeCopy()});
  await p.waitForFunction(()=>calls.includes('abort'));
  assert.ok(await p.evaluate(()=>!dirty&&state.name==='新稿.md'&&!written&&!webCopy.busy));
});
console.log('Verified Markdown copy, mixed original bytes, changed destination, stream abort, readback faults and late input OK');
