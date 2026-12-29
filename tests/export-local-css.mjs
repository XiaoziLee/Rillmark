import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

await test(async(p,k,f,q)=>{
  const source='# 正文标题\n\n文字\n\n> 引用\n\n| 字段 |\n|---|\n| 内容 |';
  const files={
    '晨光.css':'/* private-comment </style><script>bad()</script> */#write{max-width:689px} h1{color:#153257} p{font-family:Georgia,serif}',
    'base.user.css':'h1{color:#754124} blockquote{color:#123456} table th{font-weight:500}',
    '晨光.user.css':'h1{color:#641658} p{line-height:2.2}'
  };
  const reader=await p.context().browser().newPage({viewport:{width:1200,height:800}});
  const network=[];
  reader.on('request',request=>{if(/^(https?|file):/.test(request.url()))network.push(request.url());});
  const load=()=>p.evaluate(text=>loadFile({name:'正文.md',text}),source);
  const theme=async()=>{await q('#view').click();await q('#local-themes').click();};
  const settings=async()=>{await q('#export').click();await q('#html-options').click();};
  const option=name=>q('#html-settings [name='+name+']');
  const apply=()=>q('#html-settings [type=submit]').click();
  const download=async(id='export-html')=>{
    const pending=p.waitForEvent('download');
    await q('#export').click();await q('#'+id).click();
    const html=await readFile(await (await pending).path(),'utf8');
    assert.doesNotMatch(html,/private-comment|晨光|local-document-style|#paper|unexpected|<script|https?:|file:\/\//);
    await reader.goto('about:blank');
    await reader.setContent(html);
    return html;
  };
  await p.emulateMedia({colorScheme:'light'});
  await load();await theme();
  await q('#local-input').setInputFiles(Object.entries(files).map(([name,text])=>({
    name,mimeType:'text/css',buffer:Buffer.from(text)
  })));
  await q('#local-list label').nth(2).waitFor();
  await q('#local-close').click();
  await settings();
  assert.ok(await option('custom').isDisabled());
  await option('theme').selectOption('reader');
  assert.ok(!await option('custom').isChecked());
  await option('outline').check();
  await apply();
  assert.doesNotMatch(await download(),/#641658/);
  await settings();
  await option('custom').check();await option('local').check();
  await apply();
  // A changed live stylesheet must not get copied into the exported page.
  await p.evaluate(()=>document.querySelector('#local-document-style').textContent='h1{font-family:unexpected}');
  const exported=await download();
  assert.match(exported,/#641658/);
  assert.doesNotMatch(exported,/#153257|#754124/);
  assert.deepEqual(await reader.evaluate(()=>{
    const css=sel=>getComputedStyle(document.querySelector(sel));
    return [css('article h1').color,css('article p').fontFamily,css('article blockquote').color,
      css('article th').fontWeight,css('article').maxWidth,
      css('#rm-outline a').color===css('article h1').color];
  }),['rgb(100, 22, 88)','Georgia, serif','rgb(18, 52, 86)','500','809px',false]);
  await reader.emulateMedia({media:'print'});
  assert.notEqual(await reader.locator('article h1').evaluate(el=>getComputedStyle(el).color),'rgb(100, 22, 88)');
  await reader.emulateMedia({media:'screen'});
  assert.doesNotMatch(await download('export-plain'),/#641658|<style/);
  await theme();
  await q('#local-enabled').uncheck();
  await q('#local-close').click();
  assert.doesNotMatch(await download(),/#641658/);
  await theme();
  await q('#local-enabled').check();
  await q('#local-close').click();
  await load();
  assert.doesNotMatch(await download(),/#641658/);
  await settings();
  assert.ok(!await option('custom').isChecked());
  await option('custom').check();
  await option('resetOptions').click();
  assert.ok(await option('custom').isDisabled()&&!await option('custom').isChecked());
  await apply();
  assert.ok(await p.evaluate(text=>serialized()===text&&!dirty,source));
  assert.deepEqual(network,[]);
},{width:345,height:580});
