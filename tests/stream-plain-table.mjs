import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const header='|**编号**|姓名|备注|\n|---|:---:|---:|\n';
const rows=Array.from({length:16001},(_,n)=>[
  '|'+n+'|[甲](./长篇导出必须省略的隐藏路径/索引文稿.md)|'+(n%2?'乙\\|丙':'<!--内部-->![月](./月.png)')+'|\n',
  n+'\t甲\t'+(n%2?'乙|丙':'月')+'\n'
]);
const table=header+rows.map(row=>row[0]).join('');
const plain='编号\t姓名\t备注\n'+rows.map(row=>row[1]).join('');
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(18000);
  const bound=await p.evaluate(async head=>{
    let output='';
    const first=head+'|1|a|b|\n',consume=streamPlainTable(first,128,text=>output+=text);
    const a=await consume(first,false);
    const b=await consume('|2|',false);
    const c=await consume('|2|c|d|\n\n# 尾',true);
    return [a.consumed,b.consumed,c.consumed,c.done,output];
  },header);
  assert.deepEqual(bound,[header.length+8,0,8,true,'编号\t姓名\t备注\n1\ta\tb\n2\tc\td\n']);
  const input='# 题\n\n'+table+'\n## 表后\n\n'+table.trimEnd();
  assert.ok(Buffer.byteLength(input)>2097152);
  const open=p.waitForEvent('filechooser');
  await q('#open').click();
  await (await open).setFiles({name:'两表.md',mimeType:'text/markdown',buffer:Buffer.from(input.replaceAll('\n','\r\n'))});
  await q('#paper.continuous').waitFor();
  await k.press('Control+Shift+e');
  const [download]=await Promise.all([
    p.waitForEvent('download',{timeout:45000}),
    q('#export-text').click()
  ]);
  const actual=await readFile(await download.path(),'utf8');
  const expected='题\n'+plain+'表后\n'+plain;
  if(actual!==expected){
    let i=0;while(actual[i]===expected[i])i++;
    console.log('Difference at',i,actual.slice(Math.max(0,i-25),i+85),expected.slice(Math.max(0,i-25),i+85),await q('#toast').textContent());
  }
  assert.equal(actual.length,expected.length);
  assert.ok(actual===expected);
  assert.equal(await p.evaluate(()=>pageEdits.size),0);
});
console.log('Large text export with 32,002 data rows, split input, one header per table, no private links or comments OK');
