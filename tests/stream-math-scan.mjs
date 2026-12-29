import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async p=>{
  const result=await p.evaluate(()=>{
    const plain=pagePlain;
    let conversions=0;
    pagePlain=(...args)=>{conversions++;return plain(...args)};
    try{
      const text='普通段落 🌏\r\n\r\n'.repeat(2000);
      const probe=parts=>{
        const store={pieces:[],total:parts.length};
        const records=parts.map((text,page)=>({page,text}));
        indexMathPages(store,records,records.map(({page})=>({page})),null);
        return [...mathIndex(store).sheets].map(([page,list])=>[page,list.length]);
      };
      const empty=probe(Array(12).fill(text)),skipped=conversions;
      const boundaries=[['$','$\r\nx^2\r\n$$'],['\\','[\r\ny=1\r\n\\]'],
        ['~~','~math\r\nz=3\r\n~~~'],['\x60','\x60\x60math\r\nz=3\r\n\x60\x60\x60']];
      return {empty,skipped,results:boundaries.map(([a,b])=>probe([text+a,b+'\r\n\r\n'+text]))};
    }finally{pagePlain=plain}
  });
  assert.equal(result.skipped,0);
  assert.deepEqual(result.empty,[]);
  assert.deepEqual(result.results,Array(4).fill([[0,1]]));
});
console.log('plain pages skip math normalization while split delimiters keep their original owner');
