import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const key='rillmark.html-presets.v1',box=q('#html-settings');
  const list=box.locator('.preset-list button'),name=box.locator('.preset-name input');
  const field=id=>box.locator('[name="'+id+'"]');
  const button=action=>box.locator('[data-preset="'+action+'"]');
  const open=async()=>{
    await q('#export').click();await q('#html-options').click();
    await box.locator('.convert-presets summary').click();
  };
  const read=()=>p.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
  await open();
  await field('theme').selectOption('reader');await field('outline').check();
  await field('custom').check();await field('heading').fill('不能进入样式的标题');
  await field('author').fill('只属于本篇的姓名');
  await field('footer').fill('当前页脚');
  await field('local').check();
  await name.fill('读书');await k.press('Enter');
  assert.deepEqual(await read(),[{name:'读书',format:'html',settings:{theme:'reader',outline:true}}]);
  await field('theme').selectOption('night');
  await name.fill('夜间');await button('add').click();await button('up').click();
  assert.deepEqual(await list.allTextContents(),['夜间','读书']);
  await list.nth(1).click();
  assert.equal(await field('theme').inputValue(),'reader');
  assert.ok(!await field('custom').isChecked());
  assert.equal(await field('author').inputValue(),'只属于本篇的姓名');
  await field('cancel').click();
  await p.reload();await q('body[data-ready]').waitFor();await open();
  await list.first().click();
  assert.equal(await field('theme').inputValue(),'night');
  assert.ok(await field('outline').isChecked());
  assert.equal(await field('heading').inputValue(),'');
  assert.ok(!await field('local').isChecked());
  await p.evaluate(key=>localStorage.setItem(key,JSON.stringify([
    {name:'含路径',format:'html',settings:{theme:'book',outline:true,path:'no'}},
    {name:'未知',format:'html',settings:{theme:'unknown',outline:true}},
    {name:'别的类型',format:'png',settings:{theme:'night',outline:true}},
    {name:'其他窗口',format:'html',settings:{theme:'book',outline:false}}
  ])),key);
  await button('update').click();
  assert.deepEqual(await list.allTextContents(),['其他窗口']);
  assert.match(await box.locator('.convert-presets p').textContent(),/其他窗口/);
  await list.first().click();await button('remove').click();
  assert.equal(await list.count(),1);await button('remove').click();
  assert.deepEqual(await read(),[]);
  await field('cancel').click();
});
console.log('HTML layout presets omit private fields and local CSS, reject invalid rows and protect other windows');
