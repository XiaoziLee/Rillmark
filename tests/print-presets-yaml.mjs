import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {settings} from './print-pdf.js';

await test(async(p,k,f,q)=>{
  const key='rillmark.pdf-presets.v1',box=q('#print-settings'),presets=box.locator('.convert-presets');
  const rows=presets.locator('.preset-list button'),submit=box.locator('[type=submit]');
  const open=async()=>{
    const field=await settings(q);
    await presets.locator('summary').click();
    return field;
  };
  const add=async label=>{
    await presets.locator('input').fill(label);
    await presets.locator('[data-preset=add]').click();
  };
  const read=()=>p.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
  const load=text=>p.evaluate(text=>loadFile({name:'待印稿.md',text}),text);
  const snapshot=()=>p.evaluate(()=>{
    dispatchEvent(new Event('beforeprint'));
    const result=[document.querySelector('meta[name=author]')?.content??'',
      document.querySelector('#print-layout')?.textContent.includes('文首页眉')];
    dispatchEvent(new Event('afterprint'));
    return result;
  });
  const source='---\ntitle: 备案标题\nauthor: 文首作者\nheader: 文首页眉\n---\n# 第一章';
  await load(source);
  let field=await open();
  await field('top').fill('16');
  await add('旧版');
  await box.locator('#print-fields summary').click();
  await field('author').fill('本地署名');
  await field('note').fill('本地附言');
  await field('cover').check();
  await field('yaml').check();
  await add('用文首');
  const data=await read();
  assert.equal(data.length,2);
  assert.equal(Object.hasOwn(data[0].settings,'yaml'),false);
  assert.deepEqual(data[1].settings,{...data[0].settings,yaml:true});
  assert.doesNotMatch(JSON.stringify(data),/本地|备案标题|文首作者|文首页眉|author|note|cover|header/);
  await field('cancel').click();
  assert.deepEqual(await snapshot(),['',false]);
  await p.evaluate(({key,data})=>{
    const extra=(name,fields)=>({...data[1],name,settings:{...data[1].settings,...fields}});
    localStorage.setItem(key,JSON.stringify([...data,extra('字符串',{yaml:'true'}),
      extra('作者',{author:'私有'}),extra('页边距',{top:5})]));
  },{key,data});
  await p.reload();await q('body[data-ready]').waitFor();
  await load(source);field=await open();
  assert.deepEqual(await rows.allTextContents(),['旧版','用文首','页边距']);
  await rows.last().click();
  assert.equal(await submit.isDisabled(),true);
  assert.match(await box.locator('[role=status]').innerText(),/页眉/);
  await rows.nth(1).click();
  assert.equal(await submit.isEnabled(),true);
  assert.equal(await field('yaml').isVisible(),true);
  assert.equal(await field('yaml').isChecked(),true);
  assert.equal(await field('author').inputValue(),'');
  assert.equal(await field('cover').isChecked(),false);
  assert.match(await presets.locator('p').textContent(),/YAML/);
  await field('author').fill('这篇的署名');
  await submit.click();
  assert.deepEqual(await snapshot(),['文首作者',true]);
  const global=await p.evaluate(()=>localStorage.getItem('rillmark.print-layout'));
  assert.ok(global);
  assert.doesNotMatch(global,/yaml|作者|署名|header/);
  field=await open();await rows.first().click();
  assert.equal(await field('yaml').isChecked(),false);
  assert.equal(await field('author').inputValue(),'这篇的署名');
  await submit.click();
  assert.deepEqual(await snapshot(),['这篇的署名',false]);
  field=await open();await rows.nth(1).click();
  await field('yaml').uncheck();
  await presets.locator('[data-preset=update]').click();
  assert.deepEqual((await read())[1].settings,data[0].settings);
  await field('cancel').click();
  await load(source.replace('文首作者','新作者'));
  assert.deepEqual(await snapshot(),['',false]);
});
console.log('Print presets restore YAML consent only after applying, recompute page margins and omit private fields');
