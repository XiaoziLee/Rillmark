import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async p=>{
  const proof=await p.evaluate(async()=>{
    const head='|序号|内容|\n|---|---|\n', row='|一|正文|\n';
    const prefix=head+row.repeat(6500);
    const check=()=>{},seen=[];
    for(const seam of ['|','|二','|二|','|二|*','|二|**结']){
      const tail='|二|**结束**<!--私密-->|\n\n# 章末';
      const store={total:2,fetch:async()=>[
        {page:0,text:prefix+seam},{page:1,text:tail.slice(seam.length)}
      ]};
      const out=[];
      const api=streamHtml('表格','',value=>out.push(value));
      const fallbacks=await streamExport.blocks(store,api.project,check,check,api.openBlock);
      const value=out.join('');
      seen.push([fallbacks,(value.match(/<table>/g)||[]).length,(value.match(/<tr>/g)||[]).length,
        /<strong>结束<\/strong>/.test(value),!value.includes('私密'),value.includes('<h1>章末</h1>')]);
    }
    return seen;
  });
  for(const item of proof)assert.deepEqual(item,[0,1,6502,true,true,true]);
});
console.log('An incomplete row cannot prematurely end an exported table or reveal a comment');
