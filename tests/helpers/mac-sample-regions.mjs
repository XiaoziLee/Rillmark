import assert from 'node:assert/strict';

// Materialize three sample regions in the test process. The native peer
// independently verifies every byte, including the two intervening gaps.
export function sampleRegions(parts,gaps){
  assert.equal(parts.length,3);assert.equal(gaps.length,2);
  const length=areas=>areas.reduce((n,s)=>n+Buffer.byteLength(s),gaps[0]+gaps[1]);
  let comparisons=0;
  return {
    get comparisons(){return comparisons},
    init:{op:'initBands',parts,gaps},
    async disk(send,expected){
      const reply=await send({op:'checkBands',parts:expected,gaps});
      assert.deepEqual(reply,{length:length(expected),firstDifference:null});
      comparisons++;
    },
    check(base,expected,{dirty,patches}){
      assert.ok(Array.isArray(patches));
      let anchor=0,index=0;
      for(const [i,text] of base.entries()){
        const region=Buffer.from(text),out=[];
        let at=0;
        while(index<patches.length&&patches[index].offset<anchor+region.length){
          const patch=patches[index++],a=patch.offset-anchor,b=patch.next-anchor;
          assert.ok(at<=a&&a<=b&&b<=region.length,'unexpected edit outside the chosen region');
          assert.ok(region.subarray(a,b).equals(Buffer.from(patch.original)),'stale patch in region '+i);
          out.push(region.subarray(at,a),Buffer.from(patch.text));at=b;
        }
        out.push(region.subarray(at));
        assert.ok(Buffer.concat(out).equals(Buffer.from(expected[i])),'wrong bytes in region '+i);
        anchor+=region.length+(gaps[i]??0);
      }
      assert.equal(index,patches.length);
      assert.equal(dirty,base.some((s,i)=>s!==expected[i]));
    }
  };
}
