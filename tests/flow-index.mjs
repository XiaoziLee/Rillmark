import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  const scan=await p.evaluate(async()=>{
    const calls=[];
    const make=i=>({page:i,text:i===0?'~~~rust\n':i===13?'~~~\n':'# 仍是代码\n',size:21*PAGE});
    const store=createStreamStore(make(0),pageEdits,(start,count)=>{
      calls.push(count);
      return Array.from({length:count},(_,i)=>make(start+i));
    });
    const index=createFlowIndex(store);
    const inCode=await index.lookup(11);
    const after=await index.lookup(16);
    const reads=calls.length;
    await index.lookup(11);
    const cached=calls.length===reads;
    pageEdits.set(0,{text:'普通文本\n'});
    index.invalidate(0);
    const changed=await index.lookup(11);
    pageEdits.clear();
    const pending=index.lookup(20);
    index.cancel();
    return [inCode.language,inCode.fence,after.fence,cached,changed.fence,await pending,Math.max(...calls)];
  });
  assert.deepEqual(scan,['rust','~~~','',true,'',null,4]);
  await p.evaluate(async()=>{
    await webOpen(new File(['~~~rust\n','# 这整行是代码\n'.repeat(160000),'~~~\n\n# 代码结束'], '代码.md'));
    await flow.jump({page:12,offset:2000},undefined,false);
  });
  await q('pre code.language-rust').first().waitFor();
  assert.equal(await q('#paper h1').count(),0);
  assert.ok((await q('#paper pre').first().textContent()).includes('# 这整行是代码'));
  await k.press('Control+Home');
  await f.waitFor();
  assert.equal(await p.evaluate(()=>fileInfo.page),0);
});
await test(async p=>{
  const result=await p.evaluate(async()=>{
    const line='# example\n'.padEnd(PAGE-1,'x')+'\n';
    const head='~~~rust\n'.padEnd(PAGE-1,'a')+'\n';
    const file=new File([head,line.repeat(72)],'long-fence.md');
    const counts=[],frames=[];
    const store=createStreamStore(await readWebPage(file,0),pageEdits,(first,count,bodies)=>{
      counts.push(count);
      return readWebPages(file,first,count,bodies);
    });
    const index=createFlowIndex(store);
    const original=call;
    call=request=>{
      if(request.op==='scanContext')frames.push(request.pages.length);
      return original(request);
    };
    try{
      const before=await index.lookup(67),initial=counts.slice();
      pageEdits.set(18,{text:'~~~\n'});index.invalidate(18);
      const edited=await index.lookup(67);
      pageEdits.clear();index.invalidate(0);
      const originalFetch=store.fetch;
      let release,arrived;
      const got=new Promise(done=>arrived=done),gate=new Promise(done=>release=done);
      store.fetch=async(...args)=>{
        const batch=await originalFetch(...args);
        arrived();await gate;
        return batch;
      };
      const work=index.lookup(67);
      await got;
      index.cancel();release();
      const cancelled=await work;
      return {fence:before.fence,edited:edited.fence,initial,maxFrame:Math.max(...frames),
        cancelled,stale:!!index.get(0)};
    }finally{call=original;pageEdits.clear()}
  });
  assert.deepEqual(result,{fence:'~~~',edited:'',initial:[15,16,16,16,4],maxFrame:4,cancelled:null,stale:false});
});
await test(async(p,k,f)=>{
  await p.evaluate(async()=>{
    const file=new File(['~~~rust\n','let foo = 0;\n'.repeat(190000),'~~~\n'],'undo.md');
    await webOpen(file);
    await flow.jump({page:18,offset:2999},undefined,false);
  });
  await p.waitForFunction(()=>!!flow.cachedContext(17)&&!paper.hasAttribute('data-context-pending'));
  const context=await p.evaluate(async()=>{
    await flow.jump({page:18,offset:2999});
    window.firstContext=flow.cachedContext(17);
    return [firstContext.fence,active.block.kind,flow.cursor()];
  });
  assert.deepEqual(context,['~~~','code',{page:18,offset:2999}]);
  await k.insertText('甲');
  assert.ok(await p.evaluate(()=>flow.cachedContext(17)===firstContext&&!flow.cachedContext(18)));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  const kept=()=>p.evaluate(()=>[flow.cachedContext(17)===firstContext,!!flow.cachedContext(18),
    active.block.kind,!!active.block.literal,active.field===document.activeElement]);
  assert.deepEqual(await kept(),[true,false,'code',true,true]);
  await k.press('Control+y');
  await p.waitForFunction(()=>dirty&&pageEdits.get(18)?.text.includes('甲'));
  assert.deepEqual(await kept(),[true,false,'code',true,true]);
  assert.ok((await f.inputValue()).includes('甲'));
  // Invalidate the first page's own line count, but retain the context
  // before it so Undo never downgrades a live field into raw text.
  await p.evaluate(()=>flow.jump({page:17,offset:65300}));
  assert.ok(await p.evaluate(()=>active.block.literal&&flow.store.pieces[0].page===17));
  await k.insertText('乙');
  assert.ok(await p.evaluate(()=>!flow.cachedContext(17)&&pageEdits.has(17)));
  await k.press('Control+z');
  await p.waitForFunction(()=>!pageEdits.has(17)&&pageEdits.has(18));
  assert.deepEqual(await p.evaluate(()=>[active.block.kind,flow.cursor(),!!active.block.literal]),
    ['code',{page:17,offset:65300},true]);
});
console.log('progressive code fence recovery, edit invalidation, checkpoints and cancellation OK');
