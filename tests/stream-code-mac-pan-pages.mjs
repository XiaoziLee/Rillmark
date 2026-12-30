import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.ipc={postMessage(){}};
    localStorage.setItem('rillmark.fence',JSON.stringify({wrap:'scroll'}));
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(async()=>{
    // Both code blocks have the same marker, language and every line of
    // text. The opener is outside the window for each middle position.
    const first='First\n\n',rows=12700;
    const fence='~~~javascript\n'+('const x = 0; // '+'.'.repeat(64)+'\n').repeat(rows)+'~~~\n\n';
    const body=first+fence+fence+'End';
    const entry=page=>({page,text:body.slice(page*PAGE,(page+1)*PAGE),offset:page*PAGE,next:(page+1)*PAGE});
    window.ipc.postMessage=message=>{
      const {op,documentId,id,first:page,count}=JSON.parse(message);
      if(op==='readIndex'){
        const second=page*PAGE>=first.length+fence.length;
        const meta={page,blockKind:'code',blockPage:second?Math.floor((first.length+fence.length)/PAGE):0,
          blockLine:second?rows+6:3,fence:'~~~',fenceLength:3,language:'javascript',continued:body[page*PAGE-1]!=='\n',
          line:body.slice(0,page*PAGE).split('\n').length};
        queueMicrotask(()=>rillNative({id,documentId,type:'indexData',pages:[meta]}));
      }
      if(op==='readWindow')queueMicrotask(()=>rillNative({id,documentId,type:'windowData',
        pages:Array.from({length:count},(_,i)=>entry(page+i))}));
    };
    rillNative({type:'opened',name:'Two.md',large:true,...entry(0),size:body.length,documentId:44});
    await document.fonts.ready;
    window.settle=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
    window.go=async page=>{
      await flow.jump({page,offset:PAGE/2},undefined,false);
      await settle();await settle();
    };
    await go(0);
  });
  const jump=async page=>p.evaluate(page=>go(page),page);
  const pan=async x=>p.evaluate(async x=>{
    document.querySelector('.mac-code-part pre').scrollLeft=x;
    await settle();
  },x);
  const check=async x=>{
    const offsets=await p.evaluate(()=>[...document.querySelectorAll('.mac-code-part pre')].map(e=>e.scrollLeft));
    assert.ok(offsets.length&&offsets.every(n=>n===x),JSON.stringify({offsets,x}));
  };
  await pan(213);await check(213);
  await jump(5);await check(213);
  await jump(10);await check(213);
  await jump(20);await check(0);
  await pan(134);await check(134);
  await jump(7);await check(213);
  await jump(0);await check(213);
  await jump(23);await check(134);
  assert.deepEqual(await p.evaluate(()=>[dirty,pageEdits.size]),[false,0]);
},{width:440,height:700});
console.log('A pan follows the original code opener into distant read windows without moving an identical second block');
