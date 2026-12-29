import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

const title='我的 </title><script>window.executed=1</script>';
const author='作者"><img src=https://example.org/unsafe>';
const source='---\ntitle: "文稿标题"\nauthor: 研究小组 # 说明\ndescription: 读者摘要\nsecret: 私有字段\n---\n\n'+
  '[toc]\n\n# 主标题\n\n## 同名\n\n[下一处](#同名-1)\n\n> # 引用\n\n~~~\n# 代码\n~~~\n\n'+
  '段落\n\n'.repeat(34)+'#### 同名\n\n## **粗体** 和 <script>bad()</script>\n\n'+
  '![外站](https://example.org/unsafe.jpg)';

await test(async(page,keys,field,q)=>{
  const parsed=await page.evaluate(text=>[
    htmlExportOptions.frontMatter(text),
    htmlExportOptions.frontMatter('---\ntitle: 一\ntitle: 二\nauthor: &变量\n---'),
    htmlExportOptions.frontMatter('---\ntitle: 无结尾'),
    htmlExportOptions.frontMatter('正文\n---\ntitle: 不在开头\n---')
  ],source);
  assert.deepEqual(parsed,[{title:'文稿标题',author:'研究小组',description:'读者摘要'},{},{},{}]);
  const requests=[];
  let reader;
  async function download(id='export-html') {
    const pending=page.waitForEvent('download');
    await q('#export').click();await q('#'+id).click();
    const result=await readFile(await (await pending).path(),'utf8');
    assert.ok(!result.includes('私有字段'));
    // Reusing about:blank inherits the previous export's CSP on WebKit.
    await reader?.close();
    reader=await page.context().browser().newPage({viewport:{width:1100,height:740}});
    reader.on('request',r=>{if (/^https?:/.test(r.url())) requests.push(r.url());});
    await reader.setContent(result);
    assert.equal(await reader.locator('script,img,iframe,[onclick],[onload],[href]:not([href^="#rm-"])').count(),0);
    assert.equal(await reader.evaluate(()=>window.executed),undefined);
  }
  await page.evaluate(text=>loadFile({name:'测试.md',text}),source);
  const dialog=q('#html-settings'),control=name=>dialog.locator('[name='+name+']');
  const options=async()=>{
    await q('#export').click();await q('#html-options').click();await dialog.waitFor();
  };
  await options();
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await control('read').click();
  assert.equal(await control('heading').inputValue(),'文稿标题');
  assert.equal(await control('author').inputValue(),'研究小组');
  await control('theme').selectOption('book');
  await control('outline').check();
  await control('heading').fill(title);
  await control('author').fill(author);
  await control('footer').fill('署名 {{author}} · {{title}}');
  await dialog.locator('[type=submit]').click();
  assert.ok(await page.evaluate(()=>!JSON.stringify(localStorage).includes('研究小组')&&
    !JSON.stringify(localStorage).includes('unsafe')&&!JSON.stringify(localStorage).includes('读者摘要')));
  await download();
  assert.equal(await reader.title(),title);
  assert.equal(await reader.locator('meta[name=author]').getAttribute('content'),author);
  assert.equal(await reader.locator('meta[name=description]').getAttribute('content'),'读者摘要');
  assert.equal(await reader.locator('.rm-endnote').textContent(),'署名 '+author+' · '+title);
  const panel=reader.locator('#rm-outline');
  assert.equal(await reader.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(250, 246, 234)');
  const anchors=panel.locator('a');
  assert.deepEqual(await anchors.allTextContents(),['主标题','同名','同名','粗体 和 <script>bad()</script>']);
  assert.ok(await reader.evaluate(()=>{
    const ids=Array.from(document.querySelectorAll('[id]'),node=>node.id);
    return ids.length===new Set(ids).size &&
      Array.from(document.links).every(link=>document.getElementById(link.hash.slice(1)));
  }));
  await anchors.nth(2).click();
  assert.ok(await reader.locator('article h4').evaluate(el=>el.matches(':target')));
  assert.equal(await reader.locator('p a[href]').getAttribute('href'),'#rm-section-3');
  await reader.setViewportSize({width:360,height:540});
  await panel.locator(':scope > details > summary').click();
  assert.ok(await anchors.first().isHidden());
  assert.ok(await reader.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await reader.emulateMedia({media:'print'});
  assert.ok(await panel.isHidden());
  await reader.emulateMedia({media:'screen'});
  await download('export-plain');
  assert.equal(await reader.locator('#rm-outline,style,[style]').count(),0);
  assert.equal(await reader.title(),title);
  assert.equal(await reader.locator('footer').count(),1);
  assert.ok(await page.evaluate(text=>state.text===text&&!dirty,source));
  await options();
  await control('resetOptions').click();
  await control('cancel').click();
  await page.evaluate(()=>loadFile({name:'下一篇.md',text:'# 新文\n\n正文'}));
  await download();
  assert.equal(await reader.title(),'新文');
  assert.equal(await reader.locator('meta[name=author],meta[name=description],footer').count(),0);
  assert.equal(await reader.locator('#rm-outline').count(),1);
  await options();
  await control('theme').selectOption('night');
  await dialog.locator('[type=submit]').click();
  await download();
  assert.equal(await reader.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(32, 34, 35)');
  assert.deepEqual(requests,[]);
  await reader.close();
},{width:340,height:480});
console.log('HTML outline, local anchors, themes, isolated text metadata, safe footer and plain export OK');
