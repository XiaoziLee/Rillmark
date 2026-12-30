import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const start=async(edit,up)=>p.evaluate(async({edit,up})=>{
    const body='~~~javascript\n'+Array.from({length:12700},(_,i)=>{
      const id=String(i).padStart(5,'0');
      return 'const number'+id+' = "river'+id+'"; // '+'.'.repeat(31)+'\n';
    }).join('')+'~~~';
    const entry=page=>({page,text:body.slice(page*PAGE,(page+1)*PAGE),offset:page*PAGE,next:(page+1)*PAGE});
    window.tick=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
    window.measureHit=()=>[...paper.querySelectorAll('pre .syntax-string')].map(s=>[s.textContent,s.getBoundingClientRect().y]).filter(([,y])=>y>120&&y<460);
    window.ipc.postMessage=msg=>{
      const {id,documentId,op,first,count}=JSON.parse(msg);
      if(op==='readIndex'){
        queueMicrotask(()=>rillNative({id,documentId,type:'indexData',pages:[{page:first,fence:'~~~',fenceLength:3,language:'javascript',continued:body[first*PAGE-1]!=='\n'}]}));
      }
      if(op==='readWindow'){
        const reply=()=>rillNative({id,documentId,type:'windowData',pages:Array.from({length:count},(_,i)=>entry(first+i))});
        if(window.hold)window.release=reply;else queueMicrotask(reply);
      }
    };
    window.hold=false;window.release=null;
    rillNative({type:'opened',name:'First.md',large:true,...entry(0),size:body.length,documentId:23});
    await flow.jump({page:4,offset:32768},undefined,false);
    await tick();
    window.hold=true;
    let offset=up?3224:PAGE-3200;
    const page=up?3:5;
    offset=entry(page).text.indexOf('"river',offset);
    await flow.jump({page,offset},undefined,edit);
    await tick();
  },{edit,up});
  for(const [edit,up] of [[false,false],[false,true],[true,false],[true,true]]){
    await start(edit,up);
    await p.waitForFunction(()=>!!window.release);
    if(!edit){
      // Scroll past the original jump target while the next window is on hold.
      await p.evaluate(async up=>{scrollPane.scrollTop+=up?-405:405;await tick()},up);
    }
    const get=()=>p.evaluate(()=>({first:flow.store.pieces[0].page,rows:measureHit(),
        field:active?.field&&{at:flow.cursor(),y:caretY(active.field),focus:active.field===document.activeElement}}));
    const a=await get();
    await p.evaluate(async()=>{release();await tick();await tick()});
    const b=await get();
    assert.equal(a.first,3);
    assert.equal(b.first,up?2:5);
    const [label,y]=a.rows[Math.floor(a.rows.length/2)];
    const final=b.rows.find(([text])=>text===label);
    assert.ok(final&&Math.abs(final[1]-y)<1,JSON.stringify({up,edit,label,y,after:final??b.rows[0]}));
    if(edit){
      assert.deepEqual(b.field.at,a.field.at);
      assert.equal(b.field.focus,true);
      assert.ok(Math.abs(b.field.y-a.field.y)<1);
      await k.insertText('山');
      assert.ok(await p.evaluate(()=>active.field.value.slice(active.field.selectionStart-1).startsWith('山"river')));
      await k.press('Meta+z');
      await p.waitForFunction(()=>!dirty&&!flow.reading);
    }
    assert.deepEqual(await p.evaluate(()=>[dirty,pageEdits.size]),[false,0]);
  }
},{width:1040,height:700});
console.log('Mac code pages keep the same visible token and caret on both forward and backward read completion');
