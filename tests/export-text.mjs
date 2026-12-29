import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

const source=[
  '---\ntitle: 不公开\nauthor: 不公开\n---',
  '# 标题🌙',
  '> **前**<!--不公开-->文 ![图](./本地.png) [资料](../文档.md)',
  '- [x] 一\n- [ ] 二',
  '|列一|列二|\n|---|---|\n|甲|乙|',
  '~~~html\n<!--代码示例-->\n~~~',
  '尾段'
].join('\n\n');
const expected='标题🌙\n前文 图 资料\n☑ 一\n☐ 二\n列一\t列二\n甲\t乙\n<!--代码示例-->\n尾段\n';
async function launch(q){
  await q('#export').click();
  await q('#export-text').click();
}
await test(async(p,k,f,q)=>{
  await q('#source').click();
  await f.fill('<!--第一行\n第二行-->');
  await launch(q);
  assert.match(await q('#toast').textContent(),/纯文本为空/);
  await f.fill(source);
  await k.press('Control+Shift+e');
  await k.press('ArrowDown');
  assert.equal(await p.evaluate(()=>document.activeElement.id),'export-plain');
  await k.press('ArrowDown');
  assert.equal(await p.evaluate(()=>document.activeElement.id),'export-text');
  const pending=p.waitForEvent('download');
  await k.press('Enter');
  const file=await pending;
  assert.equal(file.suggestedFilename(),'未命名-导出.txt');
  assert.deepEqual(await readFile(await file.path()),Buffer.from(expected));
  assert.equal(await f.inputValue(),source);
  assert.equal(await p.evaluate(()=>dirty&&state.raw&&!pageBusy),true);
});

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.messages=[];
    window.ipc={postMessage:raw=>messages.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(()=>window.rillNative({type:'opened',documentId:5,name:'原稿.txt',text:'旧稿'}));
  await q('#source').click();await f.fill(source);
  const latest=()=>p.evaluate(()=>messages.filter(item=>item.op==='streamExport').at(-1));
  const reply=(id,info)=>p.evaluate(([id,extra])=>window.rillNative({type:'streamExport',id,...extra}),[id,info]);
  await launch(q);
  const job=await latest();
  assert.deepEqual(job,{op:'streamExport',action:'text',text:expected,id:job.id,documentId:5});
  await reply(job.id+1,{name:'过期.txt'});
  assert.equal(await q('#export').isDisabled(),true);
  await reply(job.id,{cancelled:true});
  assert.equal(await q('#toast').textContent(),'已取消导出');
  await launch(q);await reply((await latest()).id,{message:'文件已存在'});
  assert.match(await q('#toast').textContent(),/文件已存在/);
  await launch(q);await reply((await latest()).id,{name:'副本.txt'});
  assert.equal(await q('#toast').textContent(),'已导出 副本.txt');
  assert.equal(await f.inputValue(),source);
  assert.equal(await p.evaluate(()=>dirty&&state.raw&&!pageBusy&&pendingSave===null),true);
  assert.equal(await p.evaluate(()=>messages.some(x=>x.op==='save'||x.op==='exportDocument')),false);
});
console.log('Built-in plain text omits metadata, Markdown targets and comments, keeps code and protects unsaved edits');
