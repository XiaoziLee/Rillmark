import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const text='# 开头\n\n'+'练习段。'.repeat(185000)+'\n\n## 末尾\n\n正文';
  const file=p.waitForEvent('filechooser');
  await q('#open').click();await (await file).setFiles({
    name:'末尾定位.md',mimeType:'text/markdown',buffer:Buffer.from(text)
  });
  await q('.flow-run').first().waitFor();
  await q('#outline').click();await q('#outline-pin').click();
  await q('.outline-title').nth(1).click();
  await q('.heading:focus h2').click();await f.fill('### 重排后');
  await p.waitForFunction(()=>document.querySelectorAll('.outline-title')[1]?.textContent==='重排后');
  const current=()=>q('.outline-title[aria-current]').allTextContents();
  // Reflow can dispatch a delayed scroll event after input and after the
  // heading scanner has returned. The last title cannot reach the top.
  const rect=await p.evaluate(async()=>{
    const wait=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    await wait();await wait();
    const field=active.field,box=field.getBoundingClientRect(),pane=scrollPane.getBoundingClientRect();
    scrollPane.dispatchEvent(new Event('scroll'));
    await wait();await wait();
    return [field===document.activeElement,box.top>pane.top+60,box.bottom<=pane.bottom+2];
  });
  assert.deepEqual(rect,[true,true,true]);
  assert.deepEqual(await current(),['重排后']);
  await p.evaluate(()=>{scrollPane.scrollTop-=scrollPane.clientHeight*1.25});
  await p.waitForFunction(()=>document.querySelector('.outline-title[aria-current]')?.textContent==='开头');
  await k.press('Control+Home');
  await p.waitForFunction(()=>document.querySelector('.outline-title[aria-current]')?.textContent==='开头');
});
