import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.requests=[];
    window.ipc={postMessage:value=>requests.push(JSON.parse(value))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const sent=op=>p.evaluate(op=>requests.filter(r=>r.op===op),op);
  const reply=data=>p.evaluate(data=>rillNative(data),data);
  const page=page=>({page,offset:65536*page,next:65536*(page+1),
    text:(page===39?'远处':'开头')+'\r\n\r\n'+'正文\n\n'.repeat(7800)});
  await reply({...page(0),name:'长文.md',large:true,size:40*65536,type:'opened',documentId:9});
  await k.press('Control+Home');await k.press('Control+f');
  const query=q('#page-search input[type=search]');
  await query.fill('远处');await query.press('Enter');
  const first=(await sent('findPages')).at(-1).request;
  await q('#page-find-cancel').click();
  assert.deepEqual(await sent('cancelFindPages'),[{op:'cancelFindPages',id:first.id,documentId:9}]);
  const hit={page:39,start:0,endPage:39,end:2};
  await reply({type:'findResult',id:first.id,hit});
  assert.match(await q('#page-search output').textContent(),/已取消查找/);
  await query.press('Enter');
  const second=(await sent('findPages')).at(-1).request;
  await reply({type:'findResult',id:second.id,hit});
  const req=(await sent('readWindow')).at(-1);
  assert.ok(req.first>0);
  await q('#page-find-cancel').click();
  const pages=Array.from({length:req.count},(_,i)=>page(req.first+i));
  await reply({type:'windowData',id:req.id,documentId:9,pages});
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await f.inputValue(),'开头');
  assert.equal(await p.evaluate(()=>flow.cursor().page),0);
  await q('#page-regex').click();
  await query.fill('远(处)');await query.press('Enter');
  const raw=(await sent('readWindow')).at(-1);
  assert.ok(raw.id!==req.id&&raw.first<5);
  await k.press('Escape');
  await reply({type:'windowData',id:raw.id,documentId:9,pages:Array.from({length:raw.count},(_,i)=>page(raw.first+i))});
  assert.equal(await q('#page-search').count(),0);
  assert.equal((await sent('findPages')).length,2);
  assert.equal(await p.evaluate(()=>pageEdits.size),0);
  // The selection still spells the same word, but its left boundary was
  // edited. Recheck this even if the preceding page is not mounted.
  const stale=await p.evaluate(async()=>{
    const store={total:2,fetch:async(first,count)=>Array.from({length:count},(_,i)=>({
      page:first+i,text:first+i===0?'。':'词。'
    }))};
    const edits=new Map([[0,{page:0,original:'。',text:'分'}]]);
    try{
      await prepareReplacements({store,edits,regex:true,whole:true,query:'词',value:'字',
        valid:()=>true,progress:()=>{},only:{from:{page:1,offset:0},to:{page:1,offset:1},matched:'词'}});
      return 'unexpected replacement';
    }catch(error){return error.message}
  });
  assert.match(stale,/上下文已变更/);
});
console.log('Cancelled native find, late jump, pending regex read and stale word context OK');
