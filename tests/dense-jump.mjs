import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  const result=await p.evaluate(async()=>{
    const middle='段落\n\n'.repeat(3800),text=middle+'🌏末段';
    loadFile({name:'长文.md',text});
    if(!state.dense||state.large)throw Error('Expected in-memory virtual layout');
    const at={page:0,offset:middle.length+2};
    await flow.jump(at,{...at,offset:at.offset+2});
    const range=active.field.value.slice(...selection());
    await flow.jump({page:0,offset:0},undefined,false);
    return [range,state.text===text,!!active,scrollPane.scrollTop];
  });
  assert.deepEqual(result,['末段',true,false,0]);
  assert.equal(await q('#paper p').first().textContent(),'段落');
});
console.log('In-memory virtual jumps have no disk records and retain source, ranges and scroll');
