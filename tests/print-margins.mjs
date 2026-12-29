import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {settings,printPDF} from './print-pdf.js';

await test(async(page,k,f,q)=>{
  const source=['---','title: 旅行记录','author: 白露','项目:','  编号: Q-42',
    '---','# 成都','','一场晴天。','','<!-- pagebreak -->','','# 昆明','','一场小雨。','','<!-- pagebreak -->','','# 上海','','一阵风。'].join('\n');
  const load=text=>page.evaluate(text=>loadFile({name:'春日.md',text}),text);
  const preview=async()=>{
    await page.emulateMedia({media:'print'});
    await page.evaluate(()=>dispatchEvent(new Event('beforeprint')));
  };
  const after=async()=>{
    await page.evaluate(()=>dispatchEvent(new Event('afterprint')));
    await page.emulateMedia({media:'screen'});
  };
  const edit=async()=>{
    const field=await settings(q);
    await q('#print-margins summary').click();
    return field;
  };
  const submit=q('#print-settings [type=submit]');
  await load(source);
  let field=await edit();
  await field('header').fill('${title} · ${author} · ${项目.编号}');
  await field('top').fill('5');
  assert.ok(await submit.isDisabled());
  assert.match(await q('#print-settings [role=status]').innerText(),/页眉/);
  await field('top').fill('15');
  await field('footer').fill('${currentFileName} · ');
  await field('pageNumbers').click();
  assert.equal(await field('footer').inputValue(),'${currentFileName} · ${pageNo} / ${pageCount}');
  await field('bottom').fill('9');
  assert.ok(await submit.isDisabled());
  await field('bottom').fill('19');
  await q('#print-fields summary').click();
  await field('yaml').check();
  await submit.click();
  await preview();
  const css=await q('#print-layout').textContent();
  assert.match(css,/counter\(pages\)/);
  assert.match(css,/Q-42/);
  const {body}=await printPDF(page,'folios',3);
  if(body)for(const [i,text] of body.entries()){
    assert.ok(text.trimStart().startsWith('旅行记录 · 白露 · Q-42'),text);
    assert.ok(text.trimEnd().endsWith('春日 · '+(i+1)+' / 3'),text);
  }
  await after();
  field=await edit();
  assert.doesNotMatch(await page.evaluate(()=>localStorage.getItem('rillmark.print-layout')),/pageNo|header|footer/);
  await field('skipFirst').check();
  await field('bottomAlign').selectOption('center');
  await field('footer').fill('${currentFileFullName} ${pageNo}/${totalPages}');
  await submit.click();
  await preview();
  const second=await printPDF(page,'skip-first',3);
  if(second.body){
    assert.doesNotMatch(second.body[0],/Q-42|春日/);
    assert.match(second.body[1],/春日\.md\s+2\/3/);
    assert.match(second.body[2],/春日\.md\s+3\/3/);
  }
  await after();
  const changes='---\nheader:\nfooter: "${title} · ${pageNo}"\ntitle: \'X"}body{display:none}/*\'\n---\n# 实际正文';
  await page.evaluate(text=>{state.text=text;status();draw()},changes);
  await preview();
  const override=await q('#print-layout').textContent();
  assert.doesNotMatch(override,/@top-center/);
  assert.match(override,/X\\22 /);
  assert.ok(await q('#print-document h1').isVisible());
  await after();
  await load(source);
  await preview();
  assert.doesNotMatch(await q('#print-layout').textContent(),/@top-center|@bottom-center/);
  await after();
  await page.setViewportSize({width:328,height:515});
  field=await edit();
  assert.equal(await field('header').inputValue(),'');
  assert.ok(await q('#print-settings').evaluate(el=>el.scrollWidth<=el.clientWidth));
});
console.log('Repeated headers, current and total page counters, first-page suppression, YAML and margins OK');
