import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.queries=[];
    window.contextReply=(first,fence='~~~')=>{
      const {id,documentId}=queries.find(r=>r.first===first);
      const pages=[{page:first,fence,fenceLength:fence.length,language:'rust',continued:false}];
      rillNative({type:'indexData',id,documentId,pages});
    };
    window.ipc={postMessage:raw=>{
      const req=JSON.parse(raw);
      if(req.op==='readIndex'){
        queries.push(req);
        if(req.first===4)queueMicrotask(()=>contextReply(req.first));
      }
      if(req.op!=='readWindow')return;
      const {id,documentId,first,count}=req;
      const row='# fake heading\n\n- [ ] fake task\n\n'.padEnd(126,'a')+'\n\n';
      const pages=Array.from({length:count},(_,i)=>({page:first+i,text:row.repeat(512),
        offset:(first+i)*65536,next:(first+i+1)*65536}));
      queueMicrotask(()=>rillNative({type:'windowData',id,documentId,pages}));
    }};
  });
  await p.reload();
  await q('body[data-ready]').waitFor();
  await p.evaluate(()=>{
    rillNative({type:'opened',name:'cold.md',large:true,page:0,offset:0,next:PAGE,size:40*PAGE,
      text:'~~~rust\n'.padEnd(PAGE-1,'a')+'\n',documentId:9});
    window.coldFrames={incorrect:0,pending:0,ready:0};
    function check(){
      if(paper.querySelector('h1,input[type=checkbox],table'))coldFrames.incorrect++;
      if(paper.hasAttribute('data-context-pending'))coldFrames.pending++;
      if(paper.querySelector('pre code.language-rust'))coldFrames.ready++;
    }
    new MutationObserver(check).observe(paper,{childList:true,subtree:true});
    requestAnimationFrame(function frame(){check();requestAnimationFrame(frame)});
  });
  const jump=(page,edit=false)=>p.evaluate(({page,edit})=>flow.jump({page,offset:396},undefined,edit),{page,edit});
  const reply=first=>p.evaluate(first=>contextReply(first),first);
  const tick=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  // A warm answer in the same turn never exposes even a provisional frame.
  await jump(5);await tick();
  assert.equal(await p.evaluate(()=>coldFrames.pending),0);
  assert.ok(await q('#paper pre code.language-rust').count());
  // Hold the index indefinitely. Text remains visible, but the Markdown
  // examples must never become interactive, even for one frame.
  await jump(12);await tick();
  assert.match(await q('#paper').textContent(),/# fake heading/);
  assert.ok(await p.evaluate(()=>coldFrames.pending>0));
  assert.equal(await p.evaluate(()=>queries.filter(r=>r.first===11).length),1);
  await reply(11);
  await q('#paper pre code.language-rust').first().waitFor();
  await jump(18);
  await jump(23);
  await p.evaluate(()=>contextReply(17,''));
  await tick();
  assert.ok(await p.evaluate(()=>paper.hasAttribute('data-context-pending')));
  await p.evaluate(()=>lockPage(true));
  await reply(22);
  await p.evaluate(()=>lockPage(false));
  await q('#paper pre code.language-rust').first().waitFor();
  await jump(30,true);
  await f.waitFor();
  await p.evaluate(()=>window.oldField=active.field);
  const client=await p.context().newCDPSession(p);
  await client.send('Input.imeSetComposition',{text:'wen',selectionStart:3,selectionEnd:3});
  await reply(29);await tick();
  assert.ok(await p.evaluate(()=>composing&&active.field===oldField&&!dirty));
  await client.send('Input.insertText',{text:'文'});
  await p.waitForFunction(()=>!composing&&dirty&&pageEdits.get(30)?.text.includes('文'));
  await k.press('Escape');
  await q('#paper pre code.language-rust').first().waitFor();
  assert.equal(await p.evaluate(()=>coldFrames.incorrect),0);
  assert.ok(await p.evaluate(()=>coldFrames.ready>0&&pageEdits.size===1));
});
await test(async(p,k,f,q)=>{
  const reads=await p.evaluate(async()=>{
    const file=new File(['~~~rust\n','# not a heading\n'.repeat(160000)],'delay.md');
    const slice=file.slice.bind(file),positions=[];
    let release;
    const gate=new Promise(done=>{release=done;setTimeout(done,2000)});
    file.slice=(start,end)=>{
      const blob=slice(start,end);
      const page=Math.floor((start+4)/PAGE);
      const firstRead=!positions.includes(1);
      for(let i=page;i<Math.ceil((end-1)/PAGE);i++)positions.push(i);
      // Only hold the prefix scan, not a later request for page one
      // as the neighbour of a user-initiated jump back to the beginning.
      if(page!==1||!firstRead)return blob;
      return {async arrayBuffer(){await gate;return blob.arrayBuffer()}};
    };
    await webOpen(file);
    await flow.jump({page:26,offset:20},undefined,false);
    if(!paper.hasAttribute('data-context-pending'))throw Error('index wait should be bounded');
    if(paper.querySelector('h1'))throw Error('unexpected heading');
    try{await flow.jump({page:0,offset:0},undefined,false)}
    finally{release()}
    await new Promise(done=>setTimeout(done,100));
    return positions;
  });
  assert.ok(reads.includes(1)&&reads.includes(26));
  assert.ok(reads.every(page=>page<4||page>=25&&page<=27),'abandoned web prefix scan should stop');
  assert.equal(await q('#paper h1').count(),0);
});
console.log('cold seeks never mount guessed headings or tasks, stale indexes are cancelled and active IME is preserved');
