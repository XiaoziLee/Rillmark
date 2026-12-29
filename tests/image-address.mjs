import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

await test(async(page,keys,field,q)=>{
  const network=[];
  page.on('request',request=>{if (/^https?:/.test(request.url())) network.push(request.url());});
  await page.addInitScript(()=>{
    window.reads=0;
    window.mode='url';
    Object.defineProperty(navigator,'clipboard',{value:{readText:async()=>{
      reads++;
      if (mode==='denied') throw Error('denied');
      if (mode==='late') return new Promise(resolve=>{window.completeRead=resolve;});
      return 'https://example.org/图 一.png?x=1&y=2';
    }}});
  });
  await page.reload();
  await q('body[data-ready]').waitFor();
  assert.equal(await page.evaluate(()=>reads),0);
  const paths=['./本地/图 一(2).jpg','图片/大%20图.PNG','/images/图.gif','辅助　图.webp',
    'https://example.org/图 一.png?q=甲&b=2','../秘密.png','%2e%2e/image.png','file:///tmp/x.png',
    '//host/x.png','folder/%2fhidden.png','a\\b.png','a%5cb.jpg','a%00b.png','.private.png',
    'https://me:secret@example.org/x.png','javascript:x.png','data:image/png;base64,AQ==','invalid'];
  assert.deepEqual(await page.evaluate(paths=>paths.map(path=>imageDestination(path)??null),paths),
    ['./本地/图%20一%282%29.jpg','图片/大%20图.PNG','/images/图.gif','辅助%E3%80%80图.webp',
     'https://example.org/图%20一.png?q=甲&b=2',...Array(paths.length-5).fill(null)]);
  const tool=q('#insert-image-link'),dialog=q('#image-address');
  const path=dialog.locator('[name=path]'),alt=dialog.locator('[name=alt]'),caption=dialog.locator('[name=caption]');
  const submit=dialog.locator('[type=submit]');
  await field.fill('甲月亮🌓乙');
  await field.evaluate(el=>el.setSelectionRange(1,5));
  await tool.evaluate(el=>el.click());
  assert.equal(await page.evaluate(()=>reads),0);
  await keys.press('Escape');
  await dialog.waitFor({state:'detached'});
  await tool.click();
  await page.waitForFunction(()=>document.querySelector('#image-address input')?.value.length>0);
  assert.equal(await alt.inputValue(),'月亮🌓');
  assert.equal(await path.inputValue(),'https://example.org/图 一.png?x=1&y=2');
  await caption.fill('示意 "一"');
  await submit.click();
  const mark='![月亮🌓](https://example.org/图%20一.png?x=1&y=2 "示意 \\"一\\"")';
  assert.equal(await field.inputValue(),'甲'+mark+'乙');
  assert.equal(await field.evaluate(el=>el.selectionStart),mark.length+1);
  await keys.press('Escape');
  assert.match(await q('#paper .image-missing').textContent(),/月亮/);
  const download=page.waitForEvent('download');
  await q('#export').click();
  await q('#export-html').click();
  const html=await readFile(await (await download).path(),'utf8');
  assert.ok(!html.includes('example.org'));
  await keys.press('Control+z');
  assert.equal(await field.inputValue(),'甲月亮🌓乙');
  await field.fill('./素材/太阳 图.png');
  await field.selectText();
  await keys.press('Control+Shift+i');
  assert.equal(await page.evaluate(()=>reads),1);
  assert.equal(await path.inputValue(),'./素材/太阳 图.png');
  await alt.fill('太阳[亮] & *星*');
  await submit.click();
  assert.equal(await field.inputValue(),'![太阳\\[亮\\] \\& \\*星\\*](./素材/太阳%20图.png)');
  await keys.press('Escape');
  assert.match(await q('.image-missing').innerText(),/太阳\[亮\] & \*星\*/);
  await page.evaluate(()=>window.mode='denied');
  await q('#source').click();
  await field.fill('原文');
  await tool.click();
  assert.equal(await path.inputValue(),'');
  await path.fill('file:///tmp/秘密.png');
  await submit.click();
  assert.equal(await path.getAttribute('aria-invalid'),'true');
  await keys.press('Escape');
  assert.equal(await field.inputValue(),'原文');
  await page.evaluate(()=>window.mode='late');
  await tool.click();
  await alt.fill('正在输入说明');
  await page.evaluate(()=>completeRead('https://example.org/late.png'));
  assert.equal(await path.inputValue(),'https://example.org/late.png');
  assert.ok(await alt.evaluate(el=>el===document.activeElement));
  await keys.press('Escape');
  await dialog.waitFor({state:'detached'});
  await tool.click();
  await path.fill('文档/手填.png');
  await page.evaluate(()=>completeRead('https://example.org/older.jpg'));
  assert.equal(await path.inputValue(),'文档/手填.png');
  await path.press('Enter');
  assert.equal(await field.inputValue(),'原文![](文档/手填.png)');
  await tool.click();
  await page.evaluate(()=>loadFile({name:'新文档.md',text:'换文档'}));
  await page.evaluate(()=>completeRead('https://example.org/stale.jpg'));
  assert.equal(await page.evaluate(()=>state.text),'换文档');
  await dialog.waitFor({state:'detached'});
  await q('#view').click();
  await q('#readonly-mode').click();
  assert.equal(await tool.isDisabled(),true);
  assert.deepEqual(network,[]);
},{width:375,height:660});
console.log('Image addresses, user-only clipboard suggestions, source selection, offline export and cancellation OK');
