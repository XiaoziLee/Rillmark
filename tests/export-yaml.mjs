import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

const source=['---','title: 文稿一','author: 甲','description: 说明','typora-root-url: /private',
  'command: run-now','path: ../outside.md','script: "<script>bad()</script>"','---','','# 第一章'].join('\n');
await test(async(page,keys,field,q)=>{
  const cases=await page.evaluate(source=>{
    const fallback={title:'原题',author:'作者',description:'摘要',footer:''};
    const resolve=htmlExportOptions.resolve;
    return [resolve(source,fallback,'off'),resolve(source,fallback,'replace'),resolve(source,fallback,'append'),
      resolve('---\ntitle: ""\nauthor: null\ndescription: ~\n---',fallback,'replace'),
      resolve('---\nauthor: !include private\ntitle: *other\ndescription: |\n  private\n---',fallback,'append')];
  },source);
  const old={title:'原题',author:'作者',description:'摘要',footer:''};
  assert.deepEqual(cases,[old,{title:'文稿一',author:'甲',description:'说明',footer:''},
    {title:'原题 · 文稿一',author:'作者 · 甲',description:'摘要 · 说明',footer:''},old,old]);
  const incoming=[];
  page.on('request',r=>{if(/^https?:/.test(r.url()))incoming.push(r.url());});
  const open=text=>page.evaluate(text=>loadFile({name:'同名.md',text}),text);
  async function download(styled=true){
    const saving=page.waitForEvent('download');
    await q('#export').click();await q(styled?'#export-html':'#export-plain').click();
    const html=await readFile(await (await saving).path(),'utf8');
    assert.doesNotMatch(html,/run-now|outside\.md|\/private|bad\(\)/);
    return page.evaluate(text=>{
      const doc=new DOMParser().parseFromString(text,'text/html');
      const meta=name=>doc.querySelector('meta[name='+name+']')?.content;
      return [doc.title,meta('author')??'',meta('description')??'',doc.querySelector('footer')?.textContent??'',
        !!doc.querySelector('#rm-outline'),doc.querySelectorAll('script,img,iframe,object,link,base,[onclick]').length];
    },html);
  }
  await open(source);
  assert.deepEqual(await download(),['第一章','','','',false,0]);
  const dialog=q('#html-settings'),input=name=>dialog.locator('[name='+name+']');
  const settings=async()=>{
    await q('#export').click();await q('#html-options').click();await dialog.waitFor();
  };
  await settings();
  await input('local').check();await input('theme').selectOption('book');await input('outline').check();
  await input('heading').fill('自定标题');
  await input('author').fill('签字');
  await input('footer').fill('{{title}} / {{author}}');
  await dialog.locator('.html-yaml summary').click();
  await input('styledYaml').selectOption('replace');
  await input('plainYaml').selectOption('append');
  await dialog.locator('[type=submit]').click();
  assert.deepEqual(await download(),['文稿一','甲','说明','文稿一 / 甲',true,0]);
  assert.deepEqual(await download(false),['自定标题 · 文稿一','签字 · 甲','说明','自定标题 · 文稿一 / 签字 · 甲',false,0]);
  await q('#source').click();
  const title='</title><img src=https://example.org/foo>';
  const draft=source.replace('文稿一',title).replace('author: 甲','author: ""');
  await field.fill(draft);
  assert.deepEqual(await download(),[title,'签字','说明',title+' / 签字',true,0]);
  assert.equal(await field.inputValue(),draft);
  await open(source.replace('文稿一','文稿二'));
  assert.deepEqual(await download(),['第一章','','','',false,0]);
  assert.deepEqual(await download(false),['第一章','','','',false,0]);
  await settings();
  assert.equal(await input('theme').inputValue(),'default');
  assert.equal(await input('styledYaml').inputValue(),'off');
  assert.ok(!await input('local').isChecked());
  assert.deepEqual(incoming,[]);
});
console.log('Explicit YAML fields per HTML format, append and replace, live input, empty values and document isolation OK');
