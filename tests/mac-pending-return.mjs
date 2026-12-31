import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// The visible page looks like Markdown, but is inside a code example
// opened on an earlier page. Deliver that information after writing.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.events=[];
    window.ipc={postMessage:raw=>{
      const m=JSON.parse(raw);events.push(m);
      if(m.op!=='readIndex')return;
      const {id,documentId,first}=m;
      window.resumeIndex=()=>rillNative({type:'indexData',id,documentId,
        pages:[{page:first,fence:'~~~',fenceLength:3,language:'md',continued:false}]});
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const left='Weather.\r\n\r\n'.repeat(1250),right='\r\n\r\n'+'Wind.\r\n\r\n'.repeat(2400);
  const text=s=>left+s+right,at=left.replaceAll('\r\n','\n').length;
  const file={type:'opened',name:'Seasons.md',large:true,liveSave:true,liveUndo:true,
    size:65536*68,page:31,offset:65536*31,next:65536*32};
  let documentId=1;
  for(const marker of ['### ','> ','1. ','- [ ] '])for(const saving of [false,true]){
    const before=marker+'河',start=marker+'青🌱河',end=marker+'青🌱\r\n山河';
    await p.evaluate(()=>{window.resumeIndex=null;events.length=0});
    await reply({...file,documentId,text:text(before)});
    await p.waitForFunction(()=>paper.hasAttribute('data-context-pending')&&!!window.resumeIndex);
    await p.evaluate(n=>draw(n),at+marker.length);
    await k.insertText('青🌱');
    let job;
    if(saving){
      await k.press('Meta+s');
      job=await p.evaluate(()=>events.find(m=>m.op==='liveSavePages'));
      assert.equal(job.patches[0].text===text(start),true);
      await reply({type:'liveSave',documentId,id:job.id,status:'prepared'});
      assert.equal(await p.evaluate(()=>document.activeElement.id),'mac-save-input');
    }
    await k.press('Enter');await k.insertText('山');
    assert.equal(await p.evaluate(()=>document.activeElement.value),end.replace('\r\n','\n'));
    if(saving){
      await p.evaluate(()=>window.resumeIndex=null);
      await reply({...file,saved:true,documentId:documentId+1,text:text(start),
        live:{id:job.id,documentId,positions:[{from:31,page:31,offset:0}],patches:[]}});
      await p.waitForFunction(()=>!!window.resumeIndex&&!!active?.field);
    }
    await p.evaluate(()=>resumeIndex());
    await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending')&&active?.block.kind==='code');
    assert.deepEqual(await p.evaluate(want=>[pageEdits.size,pageEdits.get(31)?.text===want,dirty,
      active.field===document.activeElement,active.start+active.field.selectionStart],text(end)),
      [1,true,true,true,at+marker.length+'青🌱\n山'.length]);
    documentId+=2;
  }
});
console.log('Mac Return writes one literal CRLF before the prefix arrives, including while saving a code example');
