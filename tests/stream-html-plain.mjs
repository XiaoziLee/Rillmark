import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

const head='\ufeff---\r\ntitle: 夏夜\r\nauthor: 山月\r\ndescription: 摘要\r\nprivate: 私有字段\r\n---\r\n\r\n'+
  '[toc]\n\n# 首章\n\n前往 [文末][jump]。[^末] 式 $\\eqref{target}$\n\n'+
  '<!--内部注释-->\n\n[文档](private/note.md) ![月亮](./private/moon.png)\n\n'+
  '~~~mermaid\nflowchart LR\nA[日] --> B[月]\n~~~\n\n';
const row='|**列一**|列二|列三|\r\n';
const code='甲😀'.repeat(290000);
const tail='\n\n## 末章\n\n$$\n\\frac{a}{b}\\label{target}\n$$\n\n[jump]: #末章\n\n[^末]: 注释正文\n\n尾句';
const source=head+'|甲|乙|丙|\n|:---|:---:|---:|\n'+row.repeat(6500)+'\n~~~txt\n'+code+'\n~~~'+tail;
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  await q('#inline').click();
  await q('#equation-tags').selectOption('all');
  await q('#view').click();await q('#numbering-tree').click();await k.press('Escape');
  await p.evaluate(async data=>webOpen(new File([data],'无主题.md')),source);
  await q('#paper.continuous').waitFor();
  await k.press('Control+End');
  await p.waitForFunction(()=>flow.cursor().page===flow.store.total-1&&document.querySelector('textarea:focus'));
  await k.insertText('又一笔');
  await q('#export').click();await q('#html-options').click();
  const box=q('#html-settings'),field=name=>box.locator('[name='+name+']');
  await field('theme').selectOption('night');
  await field('heading').fill('</title><script>测试</script>');
  await field('author').fill('作者');
  await field('footer').fill('{{author}} | {{title}}');
  await box.locator('.html-yaml summary').click();
  await field('plainYaml').selectOption('append');
  await field('styledYaml').selectOption('off');
  await box.locator('[type=submit]').click();
  await p.evaluate(()=>{window.unsavedPages=JSON.stringify([...pageEdits])});
  assert.equal(await p.evaluate(()=>dirty&&pageEdits.size>0),true);
  let count=0;
  p.on('download',()=>count++);
  await q('#export').click();
  await p.evaluate(()=>{
    document.querySelector('#export-plain').click();
    document.querySelector('#stream-export-progress button').click();
  });
  await q('#stream-export-progress').waitFor({state:'detached'});
  assert.equal(count,0);
  assert.match(await q('#toast').textContent(),/已取消/);
  await k.press('Control+Shift+e');
  await k.press('ArrowDown');await k.press('ArrowDown');
  assert.equal(await p.evaluate(()=>document.activeElement.id),'export-plain');
  const pending=p.waitForEvent('download',{timeout:35000});
  await k.press('Enter');
  const download=await pending;
  assert.equal(download.suggestedFilename(),'无主题-导出.html');
  const html=await readFile(await download.path(),'utf8');
  assert.ok(html.startsWith('<!doctype html>')&&html.endsWith('</article></body></html>'));
  assert.ok(!/<style\b|\sstyle=|<script\b|@font-face|font-src|style-src|unsafe-inline|#202223|with-outline/i.test(html));
  assert.ok(!/私有字段|内部注释|private\/|data-path=|data-document=|data-heading=|data-external=/.test(html));
  assert.ok(html.includes("default-src 'none'")&&html.includes("form-action 'none'"));
  assert.equal((html.match(/<td align="right">列三/g)||[]).length,6500);
  const result=await p.evaluate(raw=>{
    const doc=new DOMParser().parseFromString(raw,'text/html');
    const text=selector=>doc.querySelector(selector)?.textContent;
    return {
      title:doc.title,author:doc.querySelector('meta[name=author]')?.content,footer:text('footer'),
      description:doc.querySelector('meta[name=description]')?.content,
      titles:[...doc.querySelectorAll('h1,h2')].map(el=>el.textContent),
      toc:[...doc.querySelectorAll('.doc-toc a')].map(a=>a.getAttribute('href')),
      jump:doc.querySelector('p a')?.getAttribute('href'),equation:doc.querySelector('a[data-equation]')?.getAttribute('href'),
      note:doc.querySelector('a.footnote-ref')?.getAttribute('href'),
      targets:[...doc.querySelectorAll('a[href]')].every(a=>doc.getElementById(a.getAttribute('href').slice(1))),
      table:[...doc.querySelectorAll('th')].map(el=>el.getAttribute('align')),
      images:text('.image-missing'),diagrams:doc.querySelectorAll('svg.diagram-flow').length,
      end:text('article > p:last-of-type'),forbidden:doc.querySelectorAll('style,[style],link,script,img,#rm-outline').length
    };
  },html.replace(/<tbody>[\s\S]*?<\/tbody>/,'<tbody></tbody>').replace(/<pre class="stream-source[\s\S]*?<\/pre>/,''));
  const title='</title><script>测试</script> · 夏夜';
  assert.deepEqual(result,{title,author:'作者 · 山月',description:'摘要',footer:'作者 · 山月 | '+title,
    titles:['首章','末章'],toc:['#rm-section-1','#rm-section-2'],jump:'#rm-section-2',equation:'#rm-eq-target',
    note:'#rm-note-1',targets:true,table:['left','center','right'],images:'月亮',diagrams:1,end:'尾句又一笔',forbidden:0});
  const body=html.match(/<code class="language-txt">([\s\S]*?)<\/code>/)?.[1];
  assert.ok(body?.replace(/<\/?span>/g,'').trimEnd()===code);
  assert.equal(await p.evaluate(()=>dirty&&JSON.stringify([...pageEdits])===unsavedPages&&
    flow.cursor().page===flow.store.total-1&&!pageBusy),true);
  assert.equal(count,1);
  const styled=await p.evaluate(async()=>htmlExportOptions.stream(flow.store,()=>{}));
  assert.equal(styled.fields.author,'作者');
  assert.ok(styled.css.includes('#202223'));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&pageEdits.size===0);
});
console.log('Unstyled long HTML keeps semantic references, alignment, metadata and unsaved text without CSS or paths');
