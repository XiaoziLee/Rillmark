import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const key='rillmark.html-presets.v1',box=q('#html-settings');
  const field=id=>box.locator('[name="'+id+'"]'),button=id=>box.locator('[data-preset="'+id+'"]');
  const presets=box.locator('.preset-list button');
  const open=async()=>{
    await q('#export').click();await q('#html-options').click();
    await box.locator('.convert-presets summary').click();
  };
  const load=text=>p.evaluate(text=>loadFile({name:'样稿.md',text}),text);
  const captured=()=>p.evaluate(()=>[true,false].map(styled=>htmlExportOptions.capture(styled).fields.author));
  const yaml='---\ntitle: 绝密项目\nauthor: 文稿签名\n---\n# 标题';
  const legacy={name:'旧版',format:'html',settings:{theme:'night',outline:false}};
  await p.evaluate(({key,legacy})=>{
    const bad=settings=>({...legacy,name:'不合规',settings:{...legacy.settings,...settings}});
    localStorage.setItem(key,JSON.stringify([legacy,bad({plainYaml:'on'}),bad({styledYaml:true}),
      bad({styledYaml:'append',author:'隐私'}),bad({plainYaml:'replace',constructor:1})]));
  },{key,legacy});
  await load(yaml);
  await open();
  assert.deepEqual(await presets.allTextContents(),['旧版']);
  await field('heading').fill('私有标题');await field('author').fill('手填作者');
  await box.locator('.html-yaml summary').click();
  await field('styledYaml').selectOption('append');await field('plainYaml').selectOption('replace');
  await box.locator('.preset-name input').fill('文首信息');await button('add').click();
  const settings={theme:'default',outline:false,styledYaml:'append',plainYaml:'replace'};
  const rows=()=>p.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
  assert.deepEqual(await rows(),[legacy,{name:'文首信息',format:'html',settings}]);
  await field('cancel').click();
  assert.deepEqual(await captured(),['','']);
  await p.reload();await q('body[data-ready]').waitFor();
  await load(yaml);await open();
  assert.equal(await field('author').inputValue(),'');
  await field('author').fill('当前署名');
  await presets.last().click();
  assert.match(await box.locator('.convert-presets p').textContent(),/YAML/);
  assert.equal(await field('plainYaml').isVisible(),true);
  assert.equal(await field('styledYaml').inputValue(),'append');
  assert.equal(await field('plainYaml').inputValue(),'replace');
  assert.deepEqual(await captured(),['','']);
  await box.locator('[type=submit]').click();
  assert.deepEqual(await captured(),['当前署名 · 文稿签名','文稿签名']);
  const long=await p.evaluate(async()=>{
    const pieces=['\ufeff---\r\naut','hor: 跨段作者\r\n---\r\n# 末章'];
    const store={total:2,fetch:async page=>[{text:pieces[page]}]};
    return Promise.all([true,false].map(async styled=>
      (await htmlExportOptions.stream(store,()=>{},styled)).fields.author));
  });
  assert.deepEqual(long,['当前署名 · 跨段作者','跨段作者']);
  await open();await presets.last().click();
  await field('styledYaml').selectOption('off');
  await button('update').click();
  assert.deepEqual((await rows())[1].settings,{theme:'default',outline:false,plainYaml:'replace'});
  await presets.first().click();
  assert.equal(await field('styledYaml').inputValue(),'off');
  assert.equal(await field('plainYaml').inputValue(),'off');
  assert.equal(await field('author').inputValue(),'当前署名');
  await box.locator('[type=submit]').click();
  assert.deepEqual(await captured(),['当前署名','当前署名']);
  await load(yaml.replace('文稿签名','别篇作者'));
  assert.deepEqual(await captured(),['','']);
});
console.log('HTML presets reload independent YAML modes by explicit choice and never retain document text');
