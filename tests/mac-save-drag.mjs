import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k)=>{
  await p.evaluate(async()=>{
    window.__rillMac=true;
    const source='a'.repeat(65530)+'Coast\n'+'船头🌙 River\n\n'+'尾声\n'.repeat(330000);
    await webOpen(new File([source],'river.md'));
    streamSelection.select({page:1,offset:4},{page:0,offset:65532});
  });
  await p.waitForFunction(()=>streamSelection.current?.data);
  assert.equal(await p.evaluate(()=>streamSelection.current.data.text),'ast\n船头🌙');
  await k.insertText('过溪🌄');
  await p.waitForFunction(()=>!flow.reading&&dirty);
  const result=await p.evaluate(()=>{
    const delta=sortedPatches(),late=pageHistory.lateEdit(delta);
    if(!late||delta.length!==2)return;
    const bad=[delta.slice(1),delta.slice().reverse()];
    for(const key of ['original','text']){
      for(const i of [0,1])bad.push(delta.map((x,j)=>j===i?{...x,[key]:x[key]+'!'}:x));
    }
    const rejected=bad.every(changes=>!pageHistory.lateEdit(changes));
    // After the saved pages have shifted, both halves fit in one page.
    function project(original,text){
      const patch={page:9,offset:9*65536,next:10*65536,original,text};
      pageHistory.rebase([patch],9,null,null,null,null,late);
      const job={};pageHistory.pendingHistory(job);
      return job.spans.undo[0]?.selection;
    }
    return {rejected,
      exact:project('Coast\n船头🌙 River','Co过溪🌄 River'),
      ambiguous:!!project('Coast\n船头🌙 Coast\n船头🌙','Co过溪🌄 Coast\n船头🌙'),
      unrelated:!!project('Coast\n船头🌙 River','Co过溪🌄 Lake')};
  });
  const at=offset=>({page:9,offset});
  assert.deepEqual(result,{rejected:true,ambiguous:false,unrelated:false,exact:{
    margins:undefined,
    before:{start:at(2),end:at(10),direction:'backward',remote:true},
    after:{start:at(6),end:at(6),direction:'none'}
  }});
});
console.log('Saving a late Mac replacement remaps both ends only for a verified, unambiguous page delta');
