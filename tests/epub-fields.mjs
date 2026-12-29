import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.jobs=[];
    window.ipc={postMessage:raw=>{
      const job=JSON.parse(raw);
      if(job.op==='exportDocument')jobs.push(job);
    }};
  });
  const network=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
  await p.reload();await q('body[data-ready]').waitFor();
  const source=['---','title: 春 & <雪>','subtitle: 副标题','creator: 王 <b> & 赵',
    'publisher: 新园出版社','date: 2024-02-29','lang: zh-Hans-CN','identifier: urn:isbn:9780306406157',
    'subject: 自然','description: 简介','rights: 保留权利','private: 不应写入',
    'cover-image: /private/cover.png','css: https://example.invalid/book.css','---','','# 首章','','正文'].join('\n');
  const open=text=>p.evaluate(text=>rillNative({type:'opened',documentId:6,name:'电子书.md',text}),text);
  await open(source);
  const box=q('#convert-settings'),panel=box.locator('.epub-fields');
  const field=name=>box.locator('[name="'+name+'"]');
  const submit=box.locator('[type=submit]');
  const sent=()=>p.evaluate(()=>jobs);
  const start=async()=>{
    await q('#export').click();await q('#export-document').click();
    assert.ok(await panel.isHidden());
    await field('format').selectOption('epub');
    assert.equal(await panel.count(),1);
    await panel.locator('summary').click();
    assert.equal(await field('epub-title').inputValue(),'');
  };
  await start();await submit.click();
  assert.equal((await sent())[0].settings,undefined);
  await start();
  await field('epub-title').fill('手填书名');
  await panel.getByText('从文首补全',{exact:true}).click();
  assert.equal(await field('epub-title').inputValue(),'手填书名');
  assert.equal(await field('epub-author').inputValue(),'王 <b> & 赵');
  assert.equal(await field('epub-language').inputValue(),'zh-Hans-CN');
  assert.equal(await panel.locator('b').count(),0);
  assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await field('epub-date').fill('2023-02-29');
  await panel.locator('summary').click();await submit.click();
  assert.ok(await field('epub-date').isVisible());
  assert.equal((await sent()).length,1);
  await field('epub-date').fill('2024-02-29');
  await field('epub-language').fill('zh/../en');await submit.click();
  assert.equal((await sent()).length,1);
  await field('epub-language').fill('zh-Hans-CN');
  await field('toc').check();await field('tocDepth').fill('2');
  await box.locator('.convert-presets summary').click();
  await box.locator('.preset-name input').fill('排版');
  await box.locator('[data-preset=add]').click();
  const stored=await p.evaluate(()=>JSON.parse(localStorage.getItem('rillmark.pandoc-presets.v1')));
  assert.deepEqual(stored,[{name:'排版',format:'epub',settings:{tocDepth:2}}]);
  await submit.click();
  const job=(await sent()).at(-1);
  assert.equal(job.format,'epub');assert.equal(job.text,source);
  assert.deepEqual(job.settings,{tocDepth:2,epub:{
    title:'手填书名',subtitle:'副标题',author:'王 <b> & 赵',publisher:'新园出版社',date:'2024-02-29',
    language:'zh-Hans-CN',identifier:'urn:isbn:9780306406157',subject:'自然',description:'简介',rights:'保留权利'}});
  await start();
  await panel.getByText('从文首补全',{exact:true}).click();
  await panel.getByText('清空书籍信息',{exact:true}).click();
  assert.equal(await field('epub-title').inputValue(),'');
  await field('epub-author').fill('临时');
  await field('format').selectOption('docx');await submit.click();
  assert.equal((await sent()).at(-1).settings,undefined);
  await start();await field('epub-title').fill('临时');
  await box.locator('.convert-presets summary').click();
  await box.locator('.preset-list button').click();
  assert.equal(await field('epub-title').inputValue(),'');
  await k.press('Escape');
  await open('---\ntitle: 重复\ntitle: 重复二\ncreator: !unknown x\ndescription: |\n  多行\n---\n\n正文');
  await start();await panel.getByText('从文首补全',{exact:true}).click();
  assert.equal(await field('epub-title').inputValue(),'');
  assert.equal(await field('epub-author').inputValue(),'');
  assert.equal(await field('epub-description').inputValue(),'');
  await k.press('Escape');
  assert.deepEqual(network,[]);
  assert.ok(!await p.evaluate(()=>dirty));
},{width:355,height:610});
console.log('EPUB publication fields are opt-in, checked and scoped to one export without leaking into presets');
