import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(30000);
  const head='# [星球][A]\n\n参见 [**末节**][sec] 和 ![示意图][图]，也可看 [a][]。\n\n';
  const tail='# 结尾\n\n[A]: https://example.org/a "出处"\n\n[sec]: #结尾\n\n[图]: <资料 图.png>\n\n';
  const file=head+'~~~text\n[sec]: #错误目标\n'+'x'.repeat(2100000)+'\n~~~\n\n'+tail;
  const open=p.waitForEvent('filechooser');await q('#open').click();
  await (await open).setFiles({name:'跨段定义.md',mimeType:'text/markdown',buffer:Buffer.from(file)});
  await q('#paper.continuous').waitFor();
  const pending=p.waitForEvent('download',{timeout:60000});
  await q('#export').click();await q('#export-stream-outline').click();
  await q('#stream-outline-settings [type=submit]').click();
  const html=await readFile(await (await pending).path(),'utf8');
  const result=await p.evaluate(html=>{
    const doc=new DOMParser().parseFromString(html,'text/html');
    const ref=doc.querySelector('article p a strong')?.parentElement;
    const id=ref?.getAttribute('href');
    return [doc.querySelector('article h1')?.textContent,doc.querySelector('nav a')?.textContent,
      ref?.textContent,id&&doc.querySelector(id)?.textContent,
      doc.querySelector('article .image-missing')?.textContent,
      doc.querySelectorAll('article a[title="出处"]').length,
      doc.querySelectorAll('[data-path],[data-document],[data-external],[href^="http"],script').length,pageEdits.size];
  },html);
  assert.deepEqual(result,['星球','星球','末节','结尾','示意图',2,0,0]);
  assert(!html.includes('资料 图.png')&&!html.includes('example.org'));
  const print=await p.evaluate(async()=>{
    const parts=['正文 [参阅][a] $x^2$','[a]: next.md "本地"'];
    state.inline=true;
    let html='';
    const doc=streamHtml('测试','',s=>html+=s,true,()=>{},true,true);
    for(const text of parts)doc.inspect({text});
    doc.prepare();
    for(const text of parts)await doc.project({text});
    await doc.footer();
    const snap=new DOMParser().parseFromString(html,'text/html');
    return [snap.querySelector('a')?.textContent,snap.querySelector('a')?.title,snap.querySelectorAll('math').length,html.includes('next.md')];
  });
  assert.deepEqual(print,['参阅','本地',1,false]);
});
console.log('Streamed reference links, images, table of contents and print equations resolve distant definitions without URLs');
