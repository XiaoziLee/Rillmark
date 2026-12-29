import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {settings,printPDF} from './print-pdf.js';
await test(async(page,k,f,q)=>{
  const source=['---','title: 纸上的城市','author: 江南','subject: "旅途 #1"','tags:',
    '  - 随笔','  - 影像','project:','  code: LC03','bad: !run no','---','# 第一章','',
    '沿着河道向前走。','','<!-- pagebreak -->','','第二章'].join('\n');
  const load=text=>page.evaluate(text=>loadFile({name:'札记.md',text}),text);
  const apply=()=>q('#print-settings button[type="submit"]').click();
  const preview=async()=>{
    await page.emulateMedia({media:'print'});
    await page.evaluate(()=>dispatchEvent(new Event('beforeprint')));
  };
  const finish=async()=>{
    await page.evaluate(()=>dispatchEvent(new Event('afterprint')));
    await page.emulateMedia({media:'screen'});
    assert.equal(await q('#print-layout,.rm-print-info,#print-document').count(),0);
  };
  const originalTitle=await page.evaluate(text=>{
    loadFile({name:'札记.md',text});return document.title;
  },source);
  assert.deepEqual(await page.evaluate(text=>Object.fromEntries(printDocumentFields.scalars(text)),source),
    {title:'纸上的城市',author:'江南',subject:'旅途 #1',tags:'随笔、影像',keywords:'随笔、影像',project:'','project.code':'LC03'});
  const yaml=text=>page.evaluate(text=>Object.fromEntries(printDocumentFields.scalars(text)),text);
  assert.deepEqual(await yaml('---\ntitle: A\ntitle: B\n---'),{});
  assert.deepEqual(await yaml('---\ntitle: A\nx: '+ 'a'.repeat(33000)+'\n---'),{});
  assert.deepEqual(await yaml('---\ntitle: A'),{});
  assert.deepEqual(await yaml('---\nkeywords: [海, "山"]\ntags: 其他\n...'),{keywords:'海、山',tags:'其他'});
  await preview();
  assert.equal(await q('.rm-print-cover').count(),0);
  assert.equal(await q('meta[name=author]').count(),0);
  await finish();
  const edit=async()=>{
    const field=await settings(q);
    await q('#print-fields summary').click();
    return field;
  };
  let field=await edit();
  await field('heading').fill('手填');
  await field('creator').fill('灯塔工作室');
  await field('author').fill('本地作者');
  await field('note').fill('归档 2026 · <img src=x>');
  await field('cover').check();
  await apply();
  await preview();
  assert.equal(await q('.rm-cover-title').textContent(),'手填');
  assert.equal(await q('.rm-cover-author').textContent(),'作者本地作者');
  assert.equal(await q('.rm-cover-note img').count(),0);
  await finish();
  field=await edit();
  await field('yaml').check();
  await apply();
  assert.doesNotMatch(await page.evaluate(()=>localStorage.getItem('rillmark.print-layout')),/灯塔|作者|手填/);
  await preview();
  assert.equal(await q('meta[name=author]').getAttribute('content'),'江南');
  assert.equal(await q('meta[name=keywords]').getAttribute('content'),'随笔、影像');
  assert.equal(await page.title(),'纸上的城市');
  const {body,info}=await printPDF(page,'cover',3);
  if(info)assert.match(info,/Title:\s*纸上的城市/);
  if(body){
    for(const content of ['纸上的城市','江南','旅途#1','灯塔工作室','随笔、影像','<imgsrc=x>'])
      assert.ok(body[0].replace(/\s+/g,'').includes(content),content);
    assert.match(body[1],/沿着河道/);assert.match(body[2],/第二章/);
  }
  await finish();
  assert.equal(await page.title(),originalTitle);
  assert.ok(await page.evaluate(text=>!dirty&&serialized()===text,source));
  field=await edit();
  await field('resetOptions').click();await field('cancel').click();
  await preview();
  assert.equal(await q('.rm-cover-title').textContent(),'纸上的城市');
  await finish();
  await load('# 同名新文稿');
  await preview();
  assert.equal(await q('.rm-print-cover,meta[name=author]').count(),0);
  await finish();
  await page.setViewportSize({width:335,height:480});
  field=await edit();
  assert.equal(await field('creator').inputValue(),'');
  assert.equal(await field('yaml').isChecked(),false);
  assert.ok(await q('#print-settings').evaluate(el=>el.scrollWidth<=el.clientWidth));
});
console.log('Document-specific cover, YAML scalars, PDF title, printed text and cleanup OK');
