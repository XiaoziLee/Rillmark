import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  const settings=await p.evaluate(()=>{
    const rejected=['p{--heading-number-style:decimal}','#write{--heading-number-style:roman}',
      '#write{--heading-number-suffix:"</style>"}','#write{--heading-number-prefix:attr(id)}',
      '#write{--heading-number-prefix:"12345678901234567"}'];
    const accepted=rejected.filter(css=>{try{localThemeRules.parse(css);return true}catch{return false}});
    const formatted=['decimal-leading-zero','upper-roman','lower-roman','upper-alpha','lower-alpha']
      .map(style=>sectionNumbers.label({label:'4.27.4000'},'tree',{style}).trim());
    return {accepted,formatted};
  });
  assert.deepEqual(settings,{accepted:[],formatted:['04.27.4000','IV.XXVII.4000','iv.xxvii.4000','D.AA.EWV','d.aa.ewv']});
  const text='# 总论\n\n[toc]\n\n### 例题\n\n## 结论\n\n[转到](#结论)';
  await p.evaluate(text=>loadFile({name:'讲义.md',text}),text);
  await q('#view').click();await q('#numbering-tree').click();await k.press('Escape');
  await q('#view').click();await q('#local-themes').click();
  const base='#write{--heading-number-prefix:"第";--heading-number-suffix:"章";--heading-number-style:upper-roman}';
  await q('#local-input').setInputFiles([
    {name:'讲义.css',buffer:Buffer.from(base),mimeType:'text/css'},
    {name:'讲义.user.css',buffer:Buffer.from('#write{--heading-number-suffix:"节"}'),mimeType:'text/css'}]);
  await q('#local-list label').nth(1).waitFor();
  const prefixes=selector=>q(selector).evaluateAll(rows=>rows.map(n=>n.dataset.numberTree.trim()));
  assert.deepEqual(await prefixes('#paper .heading [data-section]'),['第I节','第I.I节','第I.II节']);
  await q('#local-list label').nth(1).locator('input').uncheck();await k.press('Escape');
  const tree=['第I章','第I.I章','第I.II章'];
  assert.deepEqual(await prefixes('#paper .doc-toc button'),tree);
  assert.match(await q('#paper h2').evaluate(n=>getComputedStyle(n,'::before').content),/第I\.II章/);
  await q('#outline').click();assert.deepEqual(await prefixes('#outline-panel .outline-title'),tree);
  await k.press('Escape');
  const chunk=await p.evaluate(async()=>{
    let out='';
    const writer=streamHtml('讲义','',chunk=>out+=chunk);
    await writer.project({text:'# 一\n\n## 二\n\n',first:true});
    await writer.project({text:'## 三\n\n'});
    return out;
  });
  assert.match(chunk,/<h2>第I\.II章\s三<\/h2>/);
  await q('#view').click();await q('#numbering-linear').click();await k.press('Escape');
  await q('#export').click();await q('#html-options').click();
  await q('#html-settings [name=theme]').selectOption('reader');
  await q('#html-settings [type=submit]').click();
  const done=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const page=await readFile(await (await done).path(),'utf8');
  assert.deepEqual(await p.evaluate(html=>{
    const doc=new DOMParser().parseFromString(html,'text/html');
    return [doc.querySelector('#rm-section-3').textContent,doc.querySelector('p a').getAttribute('href')];
  },page),['第III章\u00a0结论','#rm-section-3']);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
});
