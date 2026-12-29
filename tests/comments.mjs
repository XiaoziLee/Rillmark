import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

await test(async (page,keys,field,q)=>{
  const block='<!--\n内部批注 B <img src="https://example.org/b.png">\n-->';
  const text=['[toc]','# 标题<!--内部批注 A-->',block,'前文<!--内部批注 C-->后文',
    '> <!--\n> 内部批注 D\n> -->','<!--内部批注 E-->后续段落','- <!--\n  内部批注 F\n  -->',
    '代码 \x60<!-- 字面量 -->\x60','~~~html\n<!-- 代码示例 -->\n~~~'].join('\n\n');
  const network=[];
  page.on('request',r=>{if (/^https?:/.test(r.url())) network.push(r.url());});
  await page.evaluate(text=>loadFile({name:'批注.md',text}),text);
  assert.equal(await q('#paper .markdown-comment').count(),6);
  assert.equal(await q('#paper .doc-toc button').first().textContent(),'标题');
  assert.equal(await q('#paper img').count(),0);
  const comment=q('#paper .html .markdown-comment').first();
  assert.equal(await comment.getAttribute('data-comment'),block);
  assert.ok(await comment.evaluate(el=>getComputedStyle(el,'::before').content.includes('内部批注 B')));
  await comment.click();
  assert.equal(await field.inputValue(),block);
  await field.press('Escape');
  assert.equal(await page.evaluate(()=>serialized()),text);
  await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
  assert.ok(await page.evaluate(()=>!document.querySelector('#print-document').outerHTML.includes('内部批注')));
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  for (const format of ['#export-html','#export-plain']) {
    const saved=page.waitForEvent('download');
    await q('#export').click();
    await q(format).click();
    const html=await readFile(await (await saved).path(),'utf8');
    assert.doesNotMatch(html,/内部批注|data-comment|example\.org/);
    assert.match(html,/前文后文/);
    assert.match(html,/后续段落/);
    assert.match(html,/字面量/);
    assert.match(html,/代码示例/);
  }
  assert.deepEqual(network,[]);
  assert.equal(await page.evaluate(()=>dirty),false);
});

console.log('Editor comments retain their exact source and stay out of TOCs, print and HTML exports OK');
