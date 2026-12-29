import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const key='rillmark.pandoc-presets.v1';
  const source='# 从未保存的正文\n\n绝不能进入预设';
  await p.addInitScript(()=>{
    window.outgoing=[];
    window.ipc={postMessage:raw=>outgoing.push(JSON.parse(raw))};
  });
  const reload=async()=>{
    await p.reload();
    await q('body[data-ready]').waitFor();
    await p.evaluate(text=>window.rillNative({type:'opened',name:'原件.md',documentId:6,text}),source);
  };
  const open=async()=>{
    await q('#export').click();await q('#export-document').click();
    await q('.convert-presets summary').click();
  };
  const box=q('#convert-settings'),list=box.locator('.preset-list button');
  const field=id=>box.locator('[name="'+id+'"]');
  const button=id=>box.locator('[data-preset="'+id+'"]');
  const name=box.locator('.preset-name input'),info=box.locator('.convert-presets p');
  const saved=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  const sent=()=>p.evaluate(()=>outgoing.filter(x=>x.op==='exportDocument'));
  await reload();
  await open();
  assert.equal(await list.count(),0);
  assert.ok(await button('remove').isHidden());
  await field('reference').check();
  await field('toc').check();
  await field('tocDepth').fill('2');
  await name.fill('  档案  ');
  await name.press('Enter');
  assert.deepEqual(await saved(),[{name:'档案',format:'docx',settings:{reference:true,tocDepth:2}}]);
  await button('add').click();
  assert.match(await info.innerText(),/同名/);
  await field('format').selectOption('commonmark');
  await box.locator('[name=wrap][value=auto]').check();
  await field('columns').fill('121');
  await field('ascii').check();
  await name.fill('技术文档');
  await button('add').click();
  await button('up').click();
  assert.deepEqual(await list.allTextContents(),['技术文档','档案']);
  await button('down').click();
  await name.fill('排版 <img onerror="oops()">');
  await button('rename').click();
  assert.equal(await box.locator('.preset-list img').count(),0);
  await field('tabStop').fill('6');
  await button('update').click();
  await button('reset').click();
  assert.equal(await field('format').inputValue(),'commonmark');
  assert.equal(await field('tabStop').inputValue(),'4');
  assert.ok(await field('columns').isDisabled());
  assert.equal((await saved())[1].settings.markdown.tabStop,6);
  assert.deepEqual(await sent(),[]);
  assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await reload();
  await open();
  const preset=(await saved())[1];
  assert.deepEqual(await list.allTextContents(),['档案',preset.name]);
  await list.nth(1).click();
  assert.equal(await field('format').inputValue(),'commonmark');
  assert.equal(await field('columns').inputValue(),'121');
  assert.equal(await field('tabStop').inputValue(),'6');
  assert.ok(await field('ascii').isChecked());
  assert.deepEqual(await sent(),[]);
  await list.first().click();
  assert.ok(await field('reference').isChecked());
  assert.equal(await field('tocDepth').inputValue(),'2');
  await button('remove').click();
  assert.equal(await list.count(),2);
  await button('remove').click();
  assert.deepEqual(await saved(),[preset]);
  await list.first().click();
  await box.locator('button[type=submit]').click();
  assert.deepEqual(await sent(),[{op:'exportDocument',format:'commonmark',text:source,documentId:6,settings:preset.settings}]);
  assert.equal(JSON.stringify(await saved()).includes(source),false);
  await open();
  await p.evaluate(k=>localStorage.setItem(k,JSON.stringify([
    {name:'bad',format:'docx',settings:{path:'x.docx'}},
    {name:'bad2',format:'markdown',settings:{markdown:{wrap:'none',columns:72,tabStop:4,eol:'lf',ascii:false,args:[]}}},
    {name:'bad3',format:'docx',settings:{},path:'file'},
    {name:'bad4',format:'external',settings:{}},
    {name:'只保留',format:'epub',settings:{tocDepth:4}}
  ])),key);
  await name.fill('别的');
  await button('add').click();
  assert.match(await info.innerText(),/其他窗口/);
  assert.deepEqual(await list.allTextContents(),['只保留']);
  assert.equal((await saved()).length,5);
  await k.press('Escape');
  await p.evaluate(k=>localStorage.setItem(k,'broken'),key);
  await open();
  assert.equal(await list.count(),0);
  assert.equal(await field('format').locator('option').count(),17);
  assert.ok(await p.evaluate(text=>!dirty&&state.text===text,source));
},{width:340,height:510});
