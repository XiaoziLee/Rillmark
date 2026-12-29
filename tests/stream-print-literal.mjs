import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const entire=process.env.RILLMARK_LONG_PRINT==='1';
  await p.evaluate(async entire=>{
    const padding=entire?'':('<!--'+'z'.repeat(50000)+'-->\n\n').repeat(42);
    // Emoji straddles the first 4096-unit soft boundary.
    window.code='x'.repeat(4095)+'🌅'+'q'.repeat(entire?2100000:133000)+'\n末尾🪐\n';
    window.print=()=>window.requested=true;
    await webOpen(new File(['# 代码\n\n',padding,'~~~text\n',code,'~~~\n\n尾段'],'长行.md'));
  },entire);
  await q('#export').click();await q('#print').click();
  await p.waitForFunction(()=>window.requested,null,{timeout:20000});
  const parts=await p.evaluate(()=>{
    const source=document.querySelector('#print-document pre.stream-code>code');
    const runs=Array.from(source.children);
    return {complete:source.textContent===code,bounded:runs.every(span=>
      span.nodeName==='SPAN'&&span.textContent.length<=4097&&!span.textContent.includes('�')),
      split:runs.length>=32,over:document.querySelector('#print-document p:last-child').textContent};
  });
  assert.deepEqual(parts,{complete:true,bounded:true,split:true,over:'尾段'});
  await p.emulateMedia({media:'print'});
  const layout=await p.evaluate(()=>{
    const source=document.querySelector('#print-document pre.stream-code>code');
    const blocks=Array.from(source.children);
    if(blocks.some(child=>getComputedStyle(child).display!=='block'))return false;
    const first=blocks[0].getBoundingClientRect(),last=blocks.at(-1).getBoundingClientRect();
    const after=document.querySelector('#print-document p:last-child').getBoundingClientRect();
    return first.height>0&&last.height>0&&first.bottom<last.top&&last.bottom<=after.top+1;
  });
  assert.equal(layout,true);
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  await p.emulateMedia({media:'screen'});
  assert.deepEqual(await p.evaluate(()=>[dirty,pageBusy,!!document.querySelector('#print-document')]),[false,false,false]);
},{width:360,height:640});
console.log('Long print code keeps bounded layout runs, split emoji and trailing prose without relying on scrolling');
