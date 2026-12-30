import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async p=>{
  const shifted=await p.evaluate(()=>{
    const runs=[{start:0,end:2},{start:2,end:8},{start:8,end:14},{start:14,end:21},
      {start:21,end:32,partial:true,blockStart:21,blockEnd:32}];
    for(const r of runs.slice(1,4))Object.assign(r,{partial:true,blockStart:2,blockEnd:21});
    const snapshot=()=>runs.map(r=>[r.start,r.end,r.blockStart??null,r.blockEnd??null]);
    const before=snapshot();
    shiftFlowRuns(runs,runs[2],-6);
    const empty=snapshot();
    shiftFlowRuns(runs,runs[2],6);
    return {before,empty,after:snapshot()};
  });
  assert.deepEqual(shifted.empty,[[0,2,null,null],[2,8,2,15],[8,8,2,15],[8,15,2,15],[15,26,15,26]]);
  assert.deepEqual(shifted.before,shifted.after);
  const sample=await p.evaluate(()=>{
    const test=(n,start)=>{
      const runs=[{height:110},{height:229},{height:198}];
      const layout=flowLayout(n,start,3,runs,60000,720);
      return {tops:runs.map(r=>r.y-layout.base),max:layout.extent,
        before:layout.locate(0),after:layout.locate(layout.extent),
        point:layout.locate(layout.end-1),middle:runs.indexOf(layout.at(layout.base+110))};
    };
    return [test(3,0),test(16384,1380),test(900000,899997)];
  });
  for(const value of sample){
    assert.ok(value.max<7601000);
    assert.deepEqual(value.tops,[0,110,339]);
    assert.equal(value.point,null);
    assert.equal(value.middle,1);
  }
  assert.equal(sample[0].before,null);
  assert.equal(sample[1].before,0);
  assert.equal(sample[1].after,16384);
  assert.equal(sample[2].after,null);
});
console.log('continuous track compression, mounted heights and end stops OK');
