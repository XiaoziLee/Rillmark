import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {settings} from './print-pdf.js';
await test(async(p,k,f,q)=>{
  const key='rillmark.pdf-presets.v1',box=q('#print-settings');
  const presets=box.locator('.convert-presets');
  const list=presets.locator('.preset-list button');
  const name=presets.locator('.preset-name input');
  const change=action=>presets.locator('[data-preset="'+action+'"]').click();
  await f.fill('页边距样稿');
  let field=await settings(q);await presets.locator('summary').click();
  await field('paper').selectOption('custom');await field('width').fill('145');await field('height').fill('208');
  await field('wide').check();await field('reading').selectOption('serif');await field('palette').selectOption('dark');
  await field('chapters').check();await field('left').fill('18.5');
  await q('#print-margins summary').click();await field('header').fill('保留在本篇');
  await q('#print-fields summary').click();await field('author').fill('不进预设');
  await name.fill('横向样张');await change('add');
  const stored=await p.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
  assert.deepEqual(stored,[{name:'横向样张',format:'pdf',settings:{
    paper:'custom',width:145,height:208,top:17,right:17,bottom:17,left:18.5,
    reading:'serif',wide:true,palette:'dark',chapters:true
  }}]);
  await field('left').fill('199');await change('update');
  assert.match(await presets.locator('p').textContent(),/检查/);
  await list.click();
  assert.equal(await field('left').inputValue(),'18.5');
  assert.equal(await field('author').inputValue(),'不进预设');
  assert.equal(await field('header').inputValue(),'保留在本篇');
  await field('cancel').click();
  await p.evaluate(()=>loadFile({name:'下一篇.md',text:'第二篇'}));
  field=await settings(q);
  await presets.locator('summary').click();await list.click();
  assert.equal(await field('palette').inputValue(),'dark');
  assert.ok(await field('wide').isChecked());assert.ok(await field('chapters').isChecked());
  assert.equal(await field('header').inputValue(),'');
  assert.equal(await field('author').inputValue(),'');
  await box.locator('[type=submit]').click();
  await p.evaluate(()=>dispatchEvent(new Event('beforeprint')));
  const css=await q('#print-layout').textContent();
  assert.match(css,/208mm 145mm/);assert.match(css,/18\.5mm/);
  assert.doesNotMatch(css,/不进预设|保留在本篇/);
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
});
console.log('PDF layout presets validate dimensions, reset between manuscripts and never capture personal fields');
