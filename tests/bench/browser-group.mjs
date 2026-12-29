import {test,withBrowserGroup} from '../browser.mjs';
import assert from 'node:assert/strict';

let original,extra;
await withBrowserGroup(async()=>{
  await assert.rejects(withBrowserGroup(()=>{}),/Nested/);
  await assert.rejects(test(async p=>{
    original=p.context().browser();
    extra=await original.newPage();
    await p.evaluate(()=>{localStorage.setItem('rill-group-check','old');window.name='previous'});
    throw Error('fixture failed');
  }),/fixture failed/);
  assert.ok(extra.isClosed());
  assert.equal(original.contexts().length,0);
  await test(async p=>{
    assert.equal(p.context().browser(),original);
    assert.deepEqual(await p.evaluate(()=>[localStorage.getItem('rill-group-check'),window.name]),[null,'']);
  });
  assert.equal(original.contexts().length,0);
});
assert.equal(original.isConnected(),false);
let next;
await test(async p=>{
  next=p.context().browser();
  assert.notEqual(next,original);
});
assert.equal(next.isConnected(),false);
console.log('Browser groups isolate storage and extra pages after a failed test, then close the engine');
