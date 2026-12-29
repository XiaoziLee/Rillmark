import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const probe=await p.evaluate(async()=>{
    const first='\ufeff开头\r\n\r\n',word='码🌳目标';
    // A four-byte scalar starts one byte before a batch boundary.
    const fill='x'.repeat(37*PAGE-new TextEncoder().encode(first).length-4);
    const file=new File([first,fill,word,'z'.repeat(11*PAGE)],'跨段.md');
    const logs=[],slice=file.slice.bind(file);
    file.slice=(...args)=>{
      const part=slice(...args);logs.push(part.size);return part;
    };
    await webOpen(file);
    const search=(query,page=0,start=0,reverse=false)=>
      webScan({id:1,page,start,reverse,query},()=>true);
    logs.length=0;
    const head=await search('开头'),initial=logs.splice(0);
    const tail=await search(word),forward=logs.splice(0);
    const back=await search(word,47,0,true);
    const origin=flow.store.pieces[0].page;
    // The immutable reader may have prefetched page 3, but its cached text
    // must never replace the unsaved overlay.
    pageEdits.set(3,{page:3,text:'已编辑\r\n新目标'});
    const changed=await search('新目标');
    pageEdits.delete(3);
    return {head,initial,tail,back,forward,changed,origin};
  });
  assert.equal(probe.head.hit.start,0);
  assert.deepEqual(probe.initial,[],'a first-page hit must not read ahead');
  assert.deepEqual(probe.tail.hit,{page:36,start:65532,endPage:37,end:4,matched:'码🌳目标'});
  assert.deepEqual(probe.back.hit,probe.tail.hit);
  assert.equal(probe.back.wrapped,false);
  assert.deepEqual(probe.changed.hit,{page:3,start:4,endPage:3,end:7,matched:'新目标'});
  assert.equal(probe.origin,0);
  assert.ok(probe.forward.length<=7,'too many file slices for 37 pages: '+probe.forward.length);
  assert.ok(probe.forward.every(bytes=>bytes<=12*65536+5));

  const corrupt=await p.evaluate(async()=>{
    const file=new File(['x'.repeat(PAGE),'先命中','a'.repeat(2*PAGE),new Uint8Array([255]),'b'.repeat(36*PAGE)],'坏页.md');
    await webOpen(file);
    const scan=query=>webScan({id:1,page:0,start:0,reverse:false,query},()=>true);
    const first=await scan('先命中');
    try{await scan('不存在');return null}
    catch{return first.hit}
  });
  assert.deepEqual(corrupt,{page:1,start:0,endPage:1,end:3,matched:'先命中'});

  for(const cancel of [true,false]){
    await p.evaluate(async()=>{
      await webOpen(new File(['A'.repeat(PAGE),'旧目标','x'.repeat(40*PAGE)],'旧文.md'));
      const store=flow.store,fetch=store.fetch;
      window.batchStarted=false;
      const wait=new Promise(resolve=>window.resumeBatch=resolve);
      let finished;
      window.batchCompleted=new Promise(resolve=>finished=resolve);
      store.fetch=async(first,count,...rest)=>{
        if(!first||count===1)return fetch(first,count,...rest);
        window.batchStarted=true;await wait;
        try{return await fetch(first,count,...rest)}finally{finished()}
      };
    });
    await k.press('Control+f');
    const query=q('#page-search input[type=search]');
    await query.fill('旧目标');await query.press('Enter');
    await p.waitForFunction(()=>window.batchStarted);
    if(cancel)await q('#page-find-cancel').click();
    else await p.evaluate(()=>webOpen(new File(['另一份文稿'],'新文.md')));
    await p.evaluate(async()=>{
      resumeBatch();
      await batchCompleted;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    if(cancel)assert.equal(await q('#page-search output').textContent(),'已取消查找');
    else assert.equal(await p.evaluate(()=>state.text),'另一份文稿');
    assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size&&state.caret===0));
  }
});
console.log('Bounded search reads, split scalar, overlay precedence, damaged pages and stale replies OK');
