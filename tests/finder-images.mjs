import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.jobs=[];
    window.ipc={postMessage:msg=>jobs.push(JSON.parse(msg))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const source='\ufeff甲段\r\n\r\n乙丙\r\n';
  const open=async(id=3)=>p.evaluate(({id,text})=>{
    rillNative({type:'opened',name:'草稿.md',documentId:id,text,size:22});
    draw(5);
  },{id,text:source});
  const inserted=await p.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=3;
    const ctx=canvas.getContext('2d');
    window.pictures=['图 甲','100% 蓝'].map((label,i)=>{
      ctx.fillStyle=i?'#123':'#456';ctx.fillRect(0,0,3,3);
      return {name:label+'.png',mime:'image/png',bytes:canvas.toDataURL().split(',')[1]};
    });
    return pictures.map(pic=>'!['+pic.name.slice(0,-4)+'](data:image/png;base64,'+pic.bytes+')').join('\r\n\r\n');
  });
  const begin=(ticket=7)=>p.evaluate(ticket=>rillNative({type:'picturePasteBegin',ticket,documentId:3}),ticket);
  const end=(ticket=7)=>p.evaluate(ticket=>rillNative({type:'picturePaste',ticket,documentId:3,pictures}),ticket);
  const data=()=>p.evaluate(()=>serialized());
  await open();
  await begin();await end(6);
  assert.equal(await data(),source);
  await end();
  await p.waitForFunction(()=>state.text.includes('100% 蓝'));
  const expected=source.replace('乙丙','乙'+inserted+'丙');
  assert.equal(await data(),expected);
  await end();
  await k.press('Control+z');assert.equal(await data(),source);
  await k.press('Control+Shift+z');assert.equal(await data(),expected);
  await k.press('Control+z');
  await open();await begin();await k.press('ArrowLeft');await end();
  assert.match(await q('#toast').textContent(),/已变化/);
  assert.equal(await data(),source);
  await begin();await k.insertText('字');await end();
  assert.equal(await data(),source.replace('乙','字乙'));
  await open();await begin();await open(4);await end();
  assert.equal(await data(),source);
  await open();await begin();await p.evaluate(()=>{state.readOnly=true});await end();
  assert.equal(await data(),source);
  assert.equal(await p.evaluate(()=>jobs.filter(j=>['copyImage','uploadImage'].includes(j.op)).length),0);
  console.log('Ordered Finder paste with exact bytes and one undo, stale ticket, selection, typing, switching and read-only checks');
});
