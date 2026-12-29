import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

async function exported(page,id){
  const download=page.waitForEvent('download');
  await page.locator('#export').click();
  await page.locator(id).click();
  const html=await readFile(await (await download).path(),'utf8');
  return page.evaluate(html=>{
    const doc=new DOMParser().parseFromString(html,'text/html');
    return {prose:doc.querySelector('article p')?.textContent,cell:doc.querySelector('td')?.textContent,
      code:doc.querySelector('pre')?.textContent};
  },html);
}

await test(async(p,k,f,q)=>{
  const source='今天:smile:真好:heart_eyes::+1:，:xyzzy: 👋';
  await f.fill(source);
  assert.equal(await q('.live .typeset p').textContent(),'今天😄真好😍👍，:xyzzy: 👋');
  assert.equal(await f.inputValue(),source);
  await k.press('Escape');
  assert.equal(await q('#paper p').textContent(),'今天😄真好😍👍，:xyzzy: 👋');
  await q('#source').click();
  assert.equal(await f.inputValue(),source);
  await q('#source').click();await k.press('Escape');
  await q('#view').click();
  assert.equal(await q('#syntax-emoji').getAttribute('aria-pressed'),'true');
  await q('#syntax-emoji').click();
  assert.equal(await q('#paper p').textContent(),source);
  assert.equal(await p.evaluate(()=>state.text),source);
  await p.reload();await p.waitForSelector('body[data-ready]');
  await f.fill(':smile:');
  assert.equal(await q('.live .typeset').count(),0);
  await k.press('Escape');
  assert.equal(await q('#paper p').textContent(),':smile:');
});

await test(async(p,k,f,q)=>{
  const source='中文:rocket:测试 \x60:rocket:\x60 \\:rocket:\n\n|图|\n|---|\n|:joy:|\n\n~~~txt\n:rocket:\n~~~';
  await f.fill(source);await k.press('Escape');
  const expected={prose:'中文🚀测试 :rocket: :rocket:',cell:'😂',code:':rocket:\n'};
  for(const format of ['#export-html','#export-plain'])assert.deepEqual(await exported(p,format),expected);
  await q('#view').click();await q('#syntax-emoji').click();await k.press('Escape');
  assert.deepEqual(await exported(p,'#export-plain'),{...expected,prose:'中文:rocket:测试 :rocket: :rocket:',cell:':joy:'});
  assert.equal(await p.evaluate(()=>state.text),source);
});
console.log('emoji aliases preserve source, CJK adjacency, escapes, code, preferences and both offline HTML exports OK');
