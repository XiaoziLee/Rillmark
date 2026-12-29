import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const start='\ufeff---\nprivate: invisible\n---\n# 文档 <script>bad()</script>\n\n'+
  '<!--内部批注-->\n\n甲<!--内部批注-->乙\n\n'+
  '[内部](../private/secret.md#title) [另见](./private/other.txt "选读")\n\n'+
  '**甲乙** ![月亮](https://invalid.example/secret.png)\n\n'+
  '|标题|数字|\n|---|---:|\n|内容|42|\n\n'+
  '$$\n\\frac{1}{2}\n$$\r\n\r\n';
const pad='a'.repeat(65536-Buffer.byteLength(start+'\n\n~~'));
const code='~~~js\nconst text = "<script>";\n\n# 这不是标题\n~~~\n\n';
const huge='~~~xml\n'+('甲🌛'.repeat(305000))+'\n\n</code></pre><script>bad()</script>\n~~~\n';
const source=start+pad+'\n\n'+code+huge+'\n$$\n\\sqrt{a^2+b^2}\n$$\n\n## 结尾';
await test(async(p,k,f,q)=>{
  const pick=p.waitForEvent('filechooser');
  await q('#open').click();
  await (await pick).setFiles({name:'草稿.md',mimeType:'text/markdown',buffer:Buffer.from(source)});
  await q('#paper.continuous .flow-run').first().waitFor();
  await k.press('Control+End');
  await p.waitForFunction(()=>flow.cursor().page===flow.store.total-1&&document.querySelector('textarea:focus'));
  await k.insertText('未保存');
  await k.press('Control+Home');
  await p.waitForFunction(()=>flow.cursor().page===0);
  await k.press('Control+Shift+e');
  const selected=()=>p.evaluate(()=>document.activeElement.id);
  assert.equal(await selected(),'export-text');
  await k.press('ArrowDown');
  assert.equal(await selected(),'export-stream-html');
  await k.press('ArrowDown');
  assert.equal(await selected(),'export-plain');
  await k.press('ArrowUp');
  assert.equal(await selected(),'export-stream-html');
  const pending=p.waitForEvent('download',{timeout:15000});
  await k.press('Enter');
  const download=await pending;
  assert.equal(download.suggestedFilename(),'草稿-导出.html');
  const html=await readFile(await download.path(),'utf8');
  assert.ok(!/内部批注|data-comment=|invisible|secret\.png|<script\b|data-path=|data-document=|private\//.test(html));
  assert.ok(html.includes('title="选读"'));
  assert.ok(html.includes("default-src 'none'")&&html.endsWith('</article></body></html>'));
  const reader=await p.context().browser().newPage();
  const requests=[];
  reader.on('request',r=>requests.push(r.url()));
  await reader.setContent(html);
  assert.equal(await reader.title(),'草稿');
  assert.equal(await reader.locator('h1').textContent(),'文档 <script>bad()</script>');
  assert.equal(await reader.locator('h2').textContent(),'结尾未保存');
  assert.equal(await reader.locator('strong').textContent(),'甲乙');
  assert.equal(await reader.locator('td').last().textContent(),'42');
  assert.equal(await reader.locator('mfrac').count(),1);
  assert.equal(await reader.locator('msqrt').count(),1);
  assert.equal(html.match(/data:font\/woff;base64,/g)?.length,1);
  assert.ok(html.includes('font-src data:')&&html.includes('GUST Font License'));
  await reader.evaluate(()=>document.fonts.ready);
  assert.deepEqual(await reader.evaluate(()=>[...document.fonts]
    .filter(f=>f.family.includes('Latin Modern Math')).map(f=>f.status)),['loaded']);
  assert.match(await reader.locator('msqrt').evaluate(n=>getComputedStyle(n).fontFamily),/Latin Modern Math/);
  assert.equal(await reader.locator('.image-missing').textContent(),'月亮');
  assert.equal(await reader.locator('script,img,iframe,form,textarea,[href]').count(),0);
  assert.deepEqual(requests,[]);
  assert.match(await reader.locator('pre:not(.stream-source) code').textContent(),/# 这不是标题/);
  assert.ok(await reader.locator('pre.stream-code code.language-xml').textContent()===huge.slice(7,-4));
  await reader.close();
  assert.match(await q('#name').textContent(),/•/);
});
console.log('Complete streamed HTML uses safe Markdown blocks and bounded, escaped code fences');
