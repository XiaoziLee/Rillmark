import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

const source='开头🙂\n\n语句[^乙]，继续[^a]，再引用[^乙]。\n\n'+
  '字面量 \x60[^乙]\x60 和 [^无定义]\n\n'+'段落\n\n'.repeat(55)+
  '[^A]: 第二条\n\n[^乙]: **第一条**，含有 <script>window.bad=1</script> 和 [文献](https://example.org/)\n\n'+
  '[^未用]: 无引用';

await test(async (page, keys, field, q)=>{
  const network=[];
  page.on('request',r=>{if (/^https?:/.test(r.url())) network.push(r.url());});
  const load=source=>page.evaluate(text=>loadFile({name:'脚注.md',text}),source);
  await load(source);
  const refs=q('#paper .footnote-ref');
  const notes=q('#paper aside.footnote');
  assert.deepEqual(await refs.allTextContents(),['1','2','1']);
  assert.equal(await notes.count(),3);
  assert.equal(await notes.last().locator('.footnote-back').count(),0);
  await refs.first().hover();
  const tip=q('#footnote-preview');
  assert.match(await tip.textContent(),/第一条，含有 <script>/);
  assert.equal(await tip.locator('script,a,button').count(),0);
  await keys.press('Escape');
  assert.equal(await tip.count(),0);
  await refs.nth(2).click();
  assert.ok(await notes.nth(1).evaluate(el=>el===document.activeElement));
  assert.equal(await page.evaluate(()=>state.caret),source.indexOf('[^乙]:'));
  assert.ok(await page.evaluate(()=>scrollPane.scrollTop>1000));
  await notes.nth(1).locator('.footnote-back').nth(1).press('Enter');
  assert.ok(await refs.nth(2).evaluate(el=>el===document.activeElement));
  assert.equal(await page.evaluate(()=>state.text),source);
  assert.equal(await page.evaluate(()=>location.hash),'');

  // A pending edit moves and renumbers the source of a previously mounted
  // reference. The target must be resolved by label, not an old ordinal.
  await q('#paper .paragraph').first().click();
  await field.fill('开头🙂[^a]');
  await refs.first().click();
  assert.ok(await notes.nth(1).evaluate(el=>el===document.activeElement));
  assert.deepEqual(await refs.allTextContents(),['1','2','1','2']);
  const edited=source.replace('开头🙂','开头🙂[^a]');
  assert.equal(await page.evaluate(()=>state.text),edited);
  assert.equal(await page.evaluate(()=>dirty),true);
  await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
  assert.equal(await q('#print-document a.footnote-ref').count(),4);
  assert.equal(await q('#print-document a.footnote-back').count(),4);
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));

  for (const format of ['#export-html','#export-plain']) {
    const pending=page.waitForEvent('download');
    await q('#export').click();
    await q(format).click();
    const html=await readFile(await (await pending).path(),'utf8');
    const reader=await page.context().browser().newPage();
    try {
      await reader.setContent(html);
      assert.equal(await reader.locator('script,[onclick],[onerror],a[href]:not([href^="#rm-note"])').count(),0);
      assert.equal(await reader.locator('a.footnote-ref').count(),4);
      assert.equal(await reader.locator('a.footnote-back').count(),4);
      assert.ok(await reader.evaluate(()=>{
        const ids=Array.from(document.querySelectorAll('[id]'),n=>n.id);
        return ids.length===new Set(ids).size && Array.from(document.querySelectorAll('[href]'))
          .every(a=>document.getElementById(a.getAttribute('href').slice(1)));
      }));
      await reader.locator('#rm-noteref-2-2').click();
      assert.equal(await reader.evaluate(()=>location.hash),'#rm-note-2');
      await reader.locator('#rm-note-2 .footnote-back').nth(1).click();
      assert.equal(await reader.evaluate(()=>location.hash),'#rm-noteref-2-2');
    } finally {
      await reader.close();
    }
  }
  await load('引文[^a"&<b>]\n\n[^a"&<b>]: 脚注🙂');
  await refs.first().click();
  assert.ok(await notes.first().evaluate(el=>el===document.activeElement));
  assert.equal(await q('#paper script,#paper [href],#paper b').count(),0);
  assert.equal(await page.evaluate(()=>window.bad),undefined);
  assert.deepEqual(network,[]);
});

console.log('Footnote preview, numbering, return links, UTF-16 edits, print and local HTML anchors OK');
