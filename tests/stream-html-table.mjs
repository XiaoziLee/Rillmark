import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const head='|编号|活动|说明|\n|--:|:---:|:---|\n';
const row=n=>'|'+n+'|**甲**|'+(n===800?'乙\\|丙':n===999?'![图](./隐私.png)':n===9999?'$x^2$':
  n===4500?'<!-- 个人信息 -->对照':'第'+n+'项')+'|\n';
const large=head+Array.from({length:11000},(_,i)=>row(i)).join('');
const source='---\nprivate: secret\n---\n# 文稿\n\n'+large+'\n## 表后\n\n'+
  'a'.repeat(2050000)+'\n\n'+large.trimEnd();

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(16000);
  await q('#inline').click();
  const bounded=await p.evaluate(async head=>{
    let out='';
    const api=streamHtml('表格','',text=>out+=text);
    const first=head+'|1|a|b|\n',session=api.openBlock(first,128,'table');
    const start=await session(first,false);
    const wait=await session('|2|c|',false);
    const huge=await session('|2|c|'+'x'.repeat(2048),false);
    const wide=api.openBlock('x'.repeat(4097)+'\n---\n',8192,'table');
    return [start.consumed===first.length,wait.consumed,huge.literal,!wide,out.endsWith('</table>\n')];
  },head);
  assert.deepEqual(bounded,[true,0,true,true,true]);
  const pick=p.waitForEvent('filechooser');
  await q('#open').click();
  await (await pick).setFiles({name:'表与正文.md',mimeType:'text/markdown',
    buffer:Buffer.from(source.replaceAll('\n','\r\n'))});
  await q('#paper.continuous').waitFor();
  const pending=p.waitForEvent('download',{timeout:35000});
  await q('#export').click();await q('#export-stream-html').click();
  await q('#stream-source-continue').click({timeout:30000});
  const html=await readFile(await (await pending).path(),'utf8');
  const count=regex=>[...html.matchAll(regex)].length;
  assert.equal(count(/<table>/g),2);
  assert.equal(count(/<thead>/g),2);
  assert.equal(count(/<tbody>/g),2);
  assert.equal(count(/<\/tbody>/g),2);
  assert.equal(count(/<\/table>/g),2);
  assert.equal(count(/<tr>/g),22002);
  assert.equal(count(/<strong>甲<\/strong>/g),22000);
  assert.equal(count(/<msup[ >]/g),2);
  assert.equal(count(/乙\|丙/g),2);
  assert.equal(count(/class="image-missing"/g),2);
  assert.equal(count(/<h2>表后<\/h2>/g),1);
  assert.ok(!/隐私|个人信息|secret|data-path|<script|<img\b/.test(html));
  assert.ok(html.indexOf('</table>')<html.indexOf('<h2>表后'));
  for(const table of html.matchAll(/<table>([\s\S]*?)<\/table>/g)){
    const numbers=[...table[1].matchAll(/<tr>\s*<td style="text-align: right">(\d+)<\/td>/g)].map(m=>+m[1]);
    assert.equal(numbers.length,11000);
    assert.ok(numbers.every((n,i)=>n===i));
    assert.equal([...table[1].matchAll(/text-align: center/g)].length,11001);
  }
  assert.equal(await p.evaluate(()=>pageEdits.size),0);
});
