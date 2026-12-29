import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
await test(async(p,k,f,q)=>{
  const requests=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});
  const body='<details>\n<summary>甲 &amp; 乙</summary>\n<p align="center">**保持** $x$ <ruby>章<rt>zhāng</rt></ruby></p>\n</details>';
  const table='<table><tr><th>说明</th><td>甲</td></tr></table>';
  const unsafe='<div onclick="window.changed=1"><img src="https://example.org/image.png"></div>';
  const entity='<p>&lt;img src=x onerror=window.changed=1&gt;</p>';
  const text=[body,table,unsafe,entity,'# 结尾'].join('\n\n');
  await f.fill(text);await k.press('Escape');
  const summary=q('#paper summary'),details=q('#paper details');
  assert.equal(await summary.textContent(),'甲 & 乙');
  assert.equal(await q('#paper ruby').isVisible(),false);
  await summary.click();await q('#paper ruby').waitFor();
  assert.equal(await q('#paper details p').textContent(),'**保持** $x$ 章zhāng');
  assert.equal(await q('#paper details :is(strong,math)').count(),0);
  assert.equal(await q('#paper :is(img,[onclick])').count(),0);
  assert.equal(await q('#paper table td').textContent(),'甲');
  assert.equal(await f.count(),0);
  await q('#paper h1').click();await k.press('Escape');
  assert.ok(await details.evaluate(e=>e.open));
  await summary.press('Space');await q('#paper ruby').waitFor({state:'hidden'});
  await summary.click();await q('#paper ruby').waitFor();
  const dl=p.waitForEvent('download');await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await dl).path(),'utf8');
  assert.deepEqual(await p.evaluate(h=>{
    const doc=new DOMParser().parseFromString(h,'text/html');
    return [doc.querySelector('details')?.open,doc.querySelector('summary')?.textContent,
      doc.querySelectorAll('[onclick],img,script').length,doc.querySelector('td')?.textContent];
  },html),[false,'甲 & 乙',0,'甲']);
  await q('#paper ruby').click();assert.equal(await f.inputValue(),body);
  await k.press('Escape');assert.equal(await p.evaluate(()=>serialized()),text);
  assert.deepEqual(requests,[]);
});
