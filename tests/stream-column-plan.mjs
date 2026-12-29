import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async p=>{
  const results=await p.evaluate(async()=>{
    const header='| 甲 | 乙 |\n| --- | :---: |';
    const source='| 旧 | 草稿🌏 |',unchanged='| 下 | **保留** |';
    const prefix='\ufeff# 前文\r\n\r\n';
    const raw=[prefix+'| 甲 | 乙 |\r\n| -','-- | :---: |\r'+source.slice(0,3),
      source.slice(3)+'\n'+unchanged+'\r\n\r\n# 外部\n','|另|表|'];
    const pages=raw.map((text,page)=>({text,page}));
    const before=pages[1].text;
    pages[1].text=before.replace('旧','原');
    const edits=new Map([[1,{original:pages[1].text,text:before}]]);
    const reads=[];
    let valid=true;
    const options={
      store:{total:pages.length,fetch:async i=>{reads.push(i);return [pages[i]]}},
      edits,origin:{page:0,line:2,header},
      snap:{point:{page:1,offset:before.indexOf('\r')+1},source,col:0},
      action:'after',valid:()=>valid,progress:()=>{}
    };
    const plan=await streamGridColumnPlan.prepare(options);
    const read=[...reads],all=new Map(edits);
    restoreEdits(all,plan.changes,'after');
    const joined=()=>pages.map(p=>all.get(p.page)?.text??p.text).join('');
    const output=joined();
    restoreEdits(all,plan.changes,'before');
    const restored=joined();
    function reject(op){
      return streamGridColumnPlan.prepare({...options,...op}).then(()=>null,err=>err.message);
    }
    const stale=await reject({snap:{...options.snap,source:'另一个版本'}});
    const conflict=await reject({edits:new Map([[1,{original:'不同',text:before}]])});
    const cancelled=await reject({progress:()=>{valid=false}});
    valid=true;
    const denied=await reject({store:{total:999,fetch:async()=>{throw Error('不应读取')}},
      snap:{...options.snap,point:{page:500,offset:0}}});
    return {output,restored,expected:raw.join(''),read,stale,conflict,cancelled,denied,
      rows:plan.rows,target:plan.target,prior:edits.get(1).text===before&&edits.size===1};
  });
  assert.equal(results.output,'\ufeff# 前文\r\n\r\n| 甲 |  | 乙 |\r\n| --- | --- | :---: |\r'+
    '| 旧 |  | 草稿🌏 |\n| 下 |  | **保留** |\r\n\r\n# 外部\n|另|表|');
  assert.equal(results.restored,results.expected);
  assert.deepEqual(results.read,[0,1,2]);
  assert.ok(results.prior);
  assert.equal(results.rows,2);
  assert.deepEqual(results.target,{source:'| 旧 |  | 草稿🌏 |',col:1,point:{page:2,offset:0}});
  for(const k of ['stale','conflict'])assert.match(results[k],/变化/);
  assert.match(results.cancelled,/取消/);
  assert.match(results.denied,/8 MiB/);
});
console.log('column staging carries partial headings and data rows, rejects stale snapshots, cancellation and excess spans');
