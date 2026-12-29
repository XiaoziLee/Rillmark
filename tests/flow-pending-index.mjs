import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async p=>{
  const result=await p.evaluate(async()=>{
    async function scan(changed){
      let release,started;
      const arrived=new Promise(done=>started=done),gate=new Promise(done=>release=done);
      const make=page=>({page,text:page?'a\n':'~~~rust\n',size:6*PAGE});
      const store=createStreamStore(make(0),pageEdits,async(start,count)=>{
        if(start+count>4){started();await gate}
        return Array.from({length:count},(_,i)=>make(start+i));
      });
      const index=createFlowIndex(store);
      const promise=index.lookup(4);
      await arrived;
      pageEdits.set(changed,{text:'b\nc\nd\n'});
      index.invalidate(changed,true);
      release();
      const row=await promise;
      const result=[row?.fence??null,row?.breaks??null,index.get(4)?.breaks??null];
      pageEdits.clear();
      return result;
    }
    return [await scan(4),await scan(0)];
  });
  assert.deepEqual(result,[['~~~',3,3],[null,null,null]]);
});
