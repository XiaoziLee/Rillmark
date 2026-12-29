import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const source='# 标题\n\n[toc]\n\n### 甲\n\n## 乙\n\n[链接](#乙)\n\n# 标题';
  await p.evaluate(text=>loadFile({name:'文稿.md',text}),source);
  await q('#view').click();await q('#numbering-tree').click();await k.press('Escape');
  await q('#export').click();await q('#html-options').click();
  await q('#html-settings [name=theme]').selectOption('reader');
  await q('#html-settings [name=outline]').check();
  await q('#html-settings [type=submit]').click();
  const expected=['1 标题','1.1 甲','1.2 乙','2 标题'];
  for(const id of ['export-html','export-plain']){
    const download=p.waitForEvent('download');
    await q('#export').click();await q('#'+id).click();
    const text=await readFile(await (await download).path(),'utf8');
    const out=await p.evaluate(text=>{
      const doc=new DOMParser().parseFromString(text,'text/html');
      const list=selector=>[...doc.querySelectorAll(selector)].map(n=>n.textContent.replace(/\s/g,' '));
      return {title:doc.title,heads:list('article>:is(h1,h2,h3)'),toc:list('.doc-toc a'),outline:list('#rm-outline a'),
        target:doc.querySelector('article>p>a').getAttribute('href')};
    },text);
    const entries=id==='export-html'?expected:['标题','甲','乙','标题'];
    assert.deepEqual(out,{title:'标题',heads:entries,toc:entries,outline:id==='export-html'?entries:[],target:'#rm-section-3'});
  }
  await p.evaluate(()=>dispatchEvent(new Event('beforeprint')));
  assert.deepEqual((await q('#print-document>:is(h1,h2,h3)').allTextContents()).map(t=>t.replace(/\s/g,' ')),expected);
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[source,false]);
  const html=await p.evaluate(async()=>{
    let out='';
    const writer=streamHtml('测试','',s=>out+=s);
    await writer.header();await writer.project({text:'# 甲\n\n## 乙\n\n',first:true});
    await writer.project({text:'### 丙\n\n# 丁\n\n'});await writer.footer();
    return out.replace(/\s/g,' ');
  });
  assert.match(html,/<h3>1\.1\.1 丙<\/h3>/);
  assert.match(html,/<h1>2 丁<\/h1>/);
});
