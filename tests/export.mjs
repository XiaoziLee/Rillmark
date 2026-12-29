import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgQIAggwH/QAAAABJRU5ErkJggg==';
const source = [
  '---\ntitle: 示例\nsecret: omit-me\n---',
  '# 试验 & 速度',
  '[内部](../private/secret.md#title) [另见](./private/other.txt "选读")',
  '- [x] 任务一\n- [ ] 任务二',
  '|长度|单位|\n|---|---:|\n|2|米|',
  '$$\n\\frac{1}{2}\n$$',
  '![月亮](' + png + ' "图一") ![未连接](https://example.org/no.jpg)',
  '<script>alert(1)</script>',
  '未保存 **内容**'
].join('\n\n');

async function download(page, id) {
  const pending = page.waitForEvent('download');
  await page.locator('#export').click();
  await page.locator(id).click();
  const result = await pending;
  assert.equal(result.suggestedFilename(),'未命名.html');
  return readFile(await result.path(),'utf8');
}

await test(async (page, keys, field, q) => {
  await field.fill(source);
  await keys.press('Control+Shift+e');
  assert.ok(await q('#export-panel').isVisible());
  await keys.press('Escape');
  assert.ok(await field.evaluate(el => el === document.activeElement));
  const html = await download(page,'#export-html');
  assert.match(html,/^<!doctype html>/i);
  assert.ok(!html.includes('omit-me'));
  assert.doesNotMatch(html,/data-document=|private\//);
  assert.match(html,/title="选读"/);
  assert.equal(await field.inputValue(),source);
  assert.ok(await page.evaluate(() => dirty && !state.raw));
  const reader = await page.context().browser().newPage();
  const requests = [];
  reader.on('request', r => { if (/^https?:/.test(r.url())) requests.push(r.url()); });
  await reader.setContent(html);
  assert.equal(await reader.title(),'试验 & 速度');
  assert.ok(await reader.locator('style').count());
  assert.equal(await reader.locator('script,iframe,form,button,textarea,[data-path],[href]').count(),0);
  assert.equal(await reader.locator('input:disabled:checked').count(),1);
  assert.equal(await reader.locator('input:disabled').count(),2);
  assert.equal(await reader.locator('strong').innerText(),'内容');
  assert.equal(await reader.locator('td').last().innerText(),'米');
  assert.equal(await reader.locator('mfrac').count(),1);
  assert.equal(await reader.locator('img').count(),1);
  assert.equal(await reader.locator('img').getAttribute('src'),png);
  assert.equal(await reader.locator('img').getAttribute('alt'),'月亮');
  assert.equal(await reader.locator('img').getAttribute('title'),'图一');
  assert.ok((await reader.locator('body').innerText()).includes('未连接'));
  assert.deepEqual(requests,[]);
  await reader.close();

  const files = page.waitForEvent('filechooser');
  await q('#open').click();
  await (await files).setFiles({name:'big.md',mimeType:'text/plain',buffer:Buffer.alloc(2*1024*1024+1,65)});
  const confirm = q('dialog button').last();
  await confirm.click();
  await q('.flow-run').first().waitFor();
  assert.ok(await q('#export').isVisible());
  await q('#export').click();
  assert.ok(await q('#export-text').isVisible());
  assert.ok(await q('#print').isVisible());
  await keys.press('Escape');
  await keys.press('Control+p');
  await q('#stream-print-progress').waitFor();
  await keys.press('Escape');
  await q('#stream-print-progress').waitFor({state:'detached'});
  assert.equal(await q('#toast').textContent(),'已取消打印');
});

await test(async (page,keys,field,q) => {
  await field.fill(source);
  await q('#export').click();
  const rect = await q('#export-panel').boundingBox();
  assert.ok(rect.x >= 0 && rect.x + rect.width <= 360);
  await keys.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'export-plain');
  const pending = page.waitForEvent('download');
  await keys.press('Enter');
  const html = await readFile(await (await pending).path(),'utf8');
  assert.ok(!/<style\b|\sstyle=|<script\b/i.test(html));
  assert.doesNotMatch(html,/data-document=|private\//);
  assert.match(html,/title="选读"/);
  assert.ok(html.includes('align="right"'));
  assert.ok(html.includes('<mfrac>'));
  assert.ok(html.includes(png));
  assert.equal(await field.inputValue(),source);
}, {width:360,height:480});

// Install an in-memory IPC host before the application initializes, then
// exercise asynchronous native relative-image requests during source editing.
await test(async (page, keys, field, q) => {
  await page.addInitScript(png => {
    window.ipc = {postMessage(raw) {
      const info = JSON.parse(raw);
      if (info.op === 'image') {
        setTimeout(() => window.rillNative({type:'image',path:info.path,url:png}),25);
      }
      if (info.op === 'exportHtml') window.output = info;
      if (info.op === 'print') window.printed = document.querySelector('#print-document img')?.src;
    }};
  },png);
  await page.reload();
  await q('body[data-ready]').waitFor();
  await q('#source').click();
  const text = '![示意图](./examples/diagram.png)';
  await field.fill(text);
  await q('#export').click();
  await q('#export-html').click();
  await page.waitForFunction(() => window.output);
  const saved = await page.evaluate(() => window.output);
  assert.deepEqual(Object.keys(saved).sort(),['html','op']);
  assert.ok(saved.html.includes(png));
  assert.ok(!saved.html.includes('examples/diagram'));
  assert.equal(await field.inputValue(),text);
  assert.ok(await page.evaluate(() => dirty && state.raw));
  await q('#export').click();
  await q('#print').click();
  await page.waitForFunction(() => window.printed);
  assert.equal(await page.evaluate(() => window.printed),png);
  assert.equal(await field.inputValue(),text);
});
await test(async (page,keys,field,q) => {
  await q('#source').click();
  const text = source + '\n\n' + '中文和数字 123\n\n'.repeat(110) + '最后一段';
  await field.fill(text);
  await page.evaluate(() => { window.print = () => { window.requestedPrint = true; }; });
  await keys.press('Control+p');
  await page.waitForFunction(() => window.requestedPrint);
  assert.ok(await q('#print-document').isHidden());
  assert.ok(await field.isVisible());
  await page.emulateMedia({media:'print'});
  assert.ok(await q('#print-document').isVisible());
  for (const selector of ['header','footer','#scroll','#toast','#export-panel']) {
    assert.ok(await q(selector).isHidden());
  }
  assert.equal(await q('#print-document h1').textContent(),'试验 & 速度');
  assert.equal(await q('#print-document mfrac').count(),1);
  assert.equal(await q('#print-document img').getAttribute('src'),png);
  assert.equal(await q('#print-document p').last().textContent(),'最后一段');
  const pdf = await page.pdf({format:'A4'});
  assert.ok(pdf.subarray(0,5).equals(Buffer.from('%PDF-')));
  assert.ok((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length >= 2);
  await page.emulateMedia({media:'screen'});
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  assert.equal(await q('#print-document').count(),0);
  assert.equal(await field.inputValue(),text);
  assert.ok(await page.evaluate(() => dirty && state.raw));
});
await test(async (page,keys,field,q) => {
  const draft = [
    '[toc]', '# **目录**', '## 同名', '> # 引用\n> [toc]', '~~~text\n# 例子\n[toc]\n~~~',
    '段落\n\n'.repeat(50), '#### 同名', '## <script>window.bad=1</script>',
    '#### ![示例图](' + png + ')', '段落\n\n'.repeat(50), '[TOC]'
  ].join('\n\n');
  await field.fill(draft);
  await keys.press('Escape');
  const preview = await q('.doc-toc').first().locator('button').allTextContents();
  assert.deepEqual(preview, ['目录', '同名', '同名', '<script>window.bad=1</script>', '示例图']);
  await q('#paper > .heading > h1').click();
  await field.fill('# 未保存的标题');
  preview[0] = '未保存的标题';
  const check = async article => {
    const headings = article.locator(':scope > [id^="rm-section-"]');
    const ids = await headings.evaluateAll(els => els.map(el => el.id));
    assert.equal(new Set(ids).size, preview.length);
    assert.equal(ids.length, preview.length);
    assert.equal(await article.locator('script, [onclick], [onerror], [href]:not([href^="#rm-section-"])').count(),0);
    const tocs = article.locator('.doc-toc');
    assert.equal(await tocs.count(),2);
    for (const toc of await tocs.all()) {
      const links = toc.locator('a');
      assert.deepEqual(await links.allTextContents(), preview);
      assert.deepEqual(await links.evaluateAll(els => els.map(el => el.hash)), ids.map(id => '#' + id));
      assert.equal(await toc.locator('ul ul ul a').count(),2);
    }
  };
  for (const format of ['#export-html','#export-plain']) {
    const html = await download(page,format);
    const reader = await page.context().browser().newPage();
    await reader.setContent(html);
    await check(reader.locator('article'));
    assert.equal(await reader.evaluate(() => window.bad),undefined);
    await reader.locator('.doc-toc').first().locator('a').nth(2).click();
    assert.ok(await reader.locator('h4').first().evaluate(el => el.matches(':target')));
    await reader.close();
  }
  await page.emulateMedia({media:'print'});
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  await check(q('#print-document'));
  const pdf = (await page.pdf({format:'A4'})).toString('latin1');
  assert.ok((pdf.match(/\/Subtype\s*\/Link\b/g) || []).length >= preview.length * 2, 'Missing PDF links');
  for (let i = 1; i <= preview.length; i++) {
    assert.ok(pdf.includes('/Dest /rm-section-' + i), 'Missing PDF destination ' + i);
  }
  await page.emulateMedia({media:'screen'});
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  assert.equal(await q('#print-document').count(),0);
  assert.equal(await field.inputValue(),'# 未保存的标题');
});
console.log('Offline styled and plain HTML, linked contents, images, print layout, multi-page PDF and desktop IPC OK');
