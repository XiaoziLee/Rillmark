import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  p.setDefaultTimeout(4500);
  for(const size of [72,42,0])for(const edit of [false,true])for(const up of [false,true]){
    await p.evaluate(async({size,up,edit})=>{
      const body=Array.from({length:12000},(_,i)=>
        '> Shore **river'+String(i).padStart(5,'0')+'** '+'.'.repeat(size||(i%5?23:118))+(size===72||!size&&i%3?'\n>\n':'\n')).join('');
      const entry=page=>({page,text:body.slice(page*PAGE,(page+1)*PAGE),offset:page*PAGE,next:(page+1)*PAGE});
      const pages=Array.from({length:Math.ceil(body.length/PAGE)},(_,i)=>entry(i));
      const contexts=call({op:'scanContext',pages}).pages;
      window.tick=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
      window.release=null;window.hold=false;
      window.ipc.postMessage=msg=>{
        const {id,documentId,op,first,count}=JSON.parse(msg);
        if(op==='readIndex')queueMicrotask(()=>rillNative({type:'indexData',id,documentId,pages:[contexts[first]]}));
        if(op==='readWindow'){
          const reply=()=>rillNative({type:'windowData',id,documentId,pages:pages.slice(first,first+count)});
          if(window.hold)window.release=reply;else queueMicrotask(reply);
        }
      };
      rillNative({type:'opened',documentId:84,name:'Window.md',large:true,...entry(0),size:body.length});
      await flow.jump({page:4,offset:32768},undefined,false);
      await tick();
      window.hold=true;
      const page=up?3:5;
      const offset=entry(page).text.indexOf('Shore',up?1300:PAGE-1600);
      await flow.jump({page,offset},undefined,edit);
      await tick();
    },{size,up,edit});
    await p.waitForFunction(()=>!!window.release);
    if(!edit)await p.evaluate(async up=>{scrollPane.scrollTop+=up?-368:368;await tick()},up);
    const sample=()=>p.evaluate(()=>({
      first:flow.store.pieces[0].page,
      rows:Array.from(paper.querySelectorAll('blockquote strong'),s=>[s.textContent,s.getBoundingClientRect().y])
        .filter(([,y])=>y>110&&y<460),
      field:active?.field&&[flow.cursor(),caretY(active.field),active.field===document.activeElement],
    }));
    const before=await sample();
    await p.evaluate(async()=>{release();await tick();await tick()});
    const after=await sample();
    assert.deepEqual([before.first,after.first],[3,up?2:5]);
    assert.ok(before.rows.length);
    const [id,y]=before.rows[Math.floor(before.rows.length/2)];
    const now=after.rows.find(row=>row[0]===id);
    assert.ok(now&&Math.abs(now[1]-y)<1,JSON.stringify({up,edit,id,y,now,first:after.rows[0]}));
    if(edit){
      assert.deepEqual(before.field[0],after.field[0]);
      assert.ok(Math.abs(before.field[1]-after.field[1])<1&&after.field[2]);
      await k.insertText('山');
      assert.ok(await p.evaluate(()=>active.field.value.slice(active.field.selectionStart-1).startsWith('山Shore')));
      await k.press('Meta+z');await p.waitForFunction(()=>!dirty&&!flow.reading);
    }
    assert.deepEqual(await p.evaluate(()=>[dirty,pageEdits.size]),[false,0]);
  }
},{width:1040,height:700});
console.log('Mac quoted paragraphs, soft lines and carets stay fixed when earlier or later disk reads finish during scrolling');
