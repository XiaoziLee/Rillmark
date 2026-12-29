import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(12000);
  const original='首段\n\n'+'Hello 12345678\n\n'.repeat(65535)+'尾段';
  const inspect=async()=>p.evaluate(()=>({
    dense:state.dense,calls:window.plans,active:active?.field?.value.slice(0,20),
    count:blocks.length
  }));
  await p.evaluate(text=>{
    window.plans=0;
    const actual=call;
    call=args=>{
      if(args.op==='streamRanges'&&args.text===state.text&&args.limit===4096)plans++;
      return actual(args);
    };
    loadFile({name:'密集稿.md',text});
  },original);
  const opened=await inspect();
  assert.equal(opened.dense,true);
  assert.equal(opened.calls,1);
  await q('.flow-run .block').nth(1).click();
  assert.equal(await f.inputValue(),'Hello 12345678');
  await k.press('Control+Home');await f.waitFor();
  assert.equal(await f.inputValue(),'首段');
  await k.press('Control+End');
  assert.equal(await f.inputValue(),'尾段');
  assert.equal((await inspect()).calls,1,'unchanged activation should not reparse a full MiB');
  const selected=await p.evaluate(()=>{
    draw(1,18000,{direction:'backward',keepRange:true});
    const field=active.field;
    return [field.value.slice(field.selectionStart,field.selectionEnd)===state.text.slice(1,18000),
      field.selectionDirection];
  });
  assert.deepEqual(selected,[true,'backward']);
  await p.evaluate(()=>draw(0));
  assert.equal((await inspect()).calls,1);
  assert.ok((await inspect()).count<200,'merged selection must not mutate the cached plan');
  await k.insertText('🌙');
  await k.press('Control+End');
  const edited=await inspect();
  assert.ok(edited.calls>1);
  assert.equal(edited.active,'尾段');
  await k.press('Control+Home');
  assert.equal(await f.inputValue(),'🌙首段');
  assert.equal((await inspect()).calls,edited.calls);
  await k.press('Control+z');
  await p.evaluate(()=>draw(0));
  assert.equal(await p.evaluate(()=>serialized()),original);
  assert.equal(await f.inputValue(),'首段');
  const undone=await inspect();
  assert.ok(undone.calls>edited.calls);
  await k.press('Control+/');
  assert.equal(await q('#raw').inputValue(),original);
  await k.press('Control+/');
  await q('.flow-run').first().waitFor();
  assert.ok((await inspect()).calls>undone.calls);
  const prior=await inspect();
  await p.evaluate(text=>loadFile({name:'相同正文.md',text}),original);
  assert.equal((await inspect()).calls,prior.calls+1);
  // Dense documents can grow past the disk opening threshold in memory.
  // Do not keep another plan for extreme range counts or oversized text.
  const capped=await p.evaluate(()=>[
    'x\n\n'.repeat(131073),('a'.repeat(4094)+'\n\n').repeat(513)
  ].map(text=>{
    const n=plans;
    loadFile({name:'限制.md',text});
    draw(0);
    return plans-n;
  }));
  assert.deepEqual(capped,[2,2]);
  await p.evaluate(()=>loadFile({name:'短文.md',text:'重新开始'}));
  assert.equal((await inspect()).dense,false);
  const beforeFile=await inspect();
  await p.evaluate(async()=>webOpen(new File(['长稿\n\n','a'.repeat(2100000)],'长稿.md')));
  await q('.flow-run').first().waitFor();
  const fresh=await inspect();
  await p.evaluate(()=>draw(0));
  assert.equal(fresh.calls,beforeFile.calls+1,'the new file starts with a fresh plan');
  assert.equal((await inspect()).calls,fresh.calls,'the first window has no preceding metadata');
});
console.log('Dense plans survive repeated activation and selection without crossing edits, documents or unrelated paged contexts');
