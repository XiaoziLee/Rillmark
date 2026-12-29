import assert from 'node:assert/strict';
import {test} from './browser.mjs';

function pages(pdf) {
  const source=pdf.toString('latin1');
  const count=(source.match(/\/Type\s*\/Page\b/g)||[]).length;
  const media=source.match(/\/MediaBox\s*\[0 0 ([.\d]+) ([.\d]+)\]/);
  assert.ok(media,'missing physical paper dimensions');
  return {count,width:+media[1]*25.4/72,height:+media[2]*25.4/72};
}
const source=['# 第一章','正文[^甲]','## 子节','~~~html\n<!-- pagebreak -->\n~~~',
  '# 第二章','|长度|单位|\n|---|---|\n|12|米|','[^甲]: 注释','# 第三章','正文'].join('\n\n');
await test(async(page,keys,field,q)=>{
  const sizes=await page.evaluate(()=>{
    const spec={paper:'a4',width:210,height:297,top:17,right:17,bottom:17,left:17,
      wide:false,reading:'editor',chapters:false};
    return [{},{wide:true},{paper:'letter'},{paper:'unknown'},{paper:'__proto__'},
      {paper:'custom',width:100,left:60,right:30},{top:'0;display:none'},{left:-1},{height:Infinity},
      {reading:'url(https://example.org)'}].map(change=>printExportOptions.dimensions({...spec,...change})??null);
  });
  assert.deepEqual(sizes,[
    {w:210,h:297,width:176,height:263},{w:297,h:210,width:263,height:176},
    {w:215.9,h:279.4,width:181.9,height:245.4},...Array(7).fill(null)]);
  await page.evaluate(text=>loadFile({name:'分页.md',text}),source);
  const dialog=q('#print-settings');
  const control=name=>dialog.locator('[name='+name+']');
  const submit=dialog.locator('[type=submit]');
  async function settings(){
    await q('#export').click();await q('#print-options').click();await dialog.waitFor();
  }
  const preview=async()=>{
    await page.emulateMedia({media:'print'});
    await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
    assert.ok(await q('#print-document').isVisible());
    assert.equal(await q('#print-layout').count(),1);
  };
  const pdf=async()=>{
    const result=pages(await page.pdf({preferCSSPageSize:true,printBackground:true}));
    await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
    await page.emulateMedia({media:'screen'});
    assert.equal(await q('#print-document,#print-layout').count(),0);
    return result;
  };
  await settings();
  assert.ok(await control('wide').isDisabled());
  await control('paper').selectOption('custom');
  await control('width').fill('90');
  await control('left').fill('70');
  assert.ok(await submit.isDisabled());
  await control('width').fill('');
  await control('paper').selectOption('a5');
  await control('wide').check();
  for (const [i,edge] of ['top','right','bottom','left'].entries()) await control(edge).fill(String(10+i));
  assert.ok(await submit.isEnabled());
  assert.match(await dialog.locator('[role=status]').textContent(),/正文区域 186 × 126 mm/);
  await control('chapters').check();
  await control('reading').selectOption('serif');
  await submit.click();
  await preview();
  const margin=await q('#print-layout').evaluate(el=>el.sheet.cssRules[0].style.margin);
  assert.equal(margin,'10mm 11mm 12mm 13mm');
  assert.equal(await q('#print-document .rm-print-break').count(),0);
  assert.equal(await q('#print-document .footnote-back').count(),1);
  assert.equal(await q('#print-document table').count(),1);
  assert.match(await q('#print-document').evaluate(el=>getComputedStyle(el).fontFamily),/Georgia/);
  const first=await pdf();
  assert.equal(first.count,3);
  assert.ok(Math.abs(first.width-210)<0.6&&Math.abs(first.height-148)<0.6,JSON.stringify(first));
  assert.ok(await page.evaluate(text=>serialized()===text&&!dirty,source));
  await settings();
  await control('resetOptions').click();
  await control('cancel').click();
  await settings();
  assert.equal(await control('paper').inputValue(),'a5');
  await control('resetOptions').click();
  await control('paper').selectOption('custom');
  await control('width').fill('145.5');await control('height').fill('205');
  await submit.click();
  const manual=['<!-- pagebreak -->','# 开始','正文','<!-- pagebreak -->后续仍在本页',
    '<!-- pagebreak -->','~~~mermaid\ngraph LR; A --> B\n~~~','再次分页',
    '<div style="page-break-after: always;"></div>','末页','<!-- pagebreak -->'].join('\n\n');
  await page.evaluate(text=>loadFile({name:'手动分页.md',text}),manual);
  await preview();
  assert.equal(await q('#print-document .rm-print-break').count(),2);
  assert.equal(await q('#print-document svg.rm-print-break').count(),1);
  assert.match(await q('#print-document').textContent(),/后续仍在本页/);
  assert.equal(await q('#print-document pre,#print-document .markdown-comment').count(),0);
  const second=await pdf();
  assert.equal(second.count,3);
  assert.ok(Math.abs(second.width-145.5)<0.6&&Math.abs(second.height-205)<0.6,JSON.stringify(second));
  assert.equal(await page.evaluate(()=>state.text),manual);
  await page.reload();await q('body[data-ready]').waitFor();
  await page.setViewportSize({width:335,height:500});
  await settings();
  assert.equal(await control('paper').inputValue(),'custom');
  assert.equal(await control('width').inputValue(),'145.5');
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await keys.press('Escape');
});
console.log('Physical PDF sizes, four margins, heading and manual page breaks, footnotes, storage and cleanup OK');
