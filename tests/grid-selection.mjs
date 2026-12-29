import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  const source='|项|链接|空白|\n|:---|---:|---|\n|**甲**|[跳转](文档.md)| |\n|乙|丙|丁|';
  await f.fill(source);await k.press('Escape');await q('td').nth(1).click();
  const selected=()=>q('.grid-editor input:focus').evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd));
  await k.press('Control+e');
  assert.equal(await selected(),'[跳转](文档.md)');
  await k.press('Control+l');
  assert.equal(await q('#stats-panel').count(),0);
  assert.equal(await q('tr[aria-selected=true] td').count(),3);
  const copy=await p.evaluate(()=>{
    // Firefox can create its own DataTransfer for synthetic clipboard
    // events. Inspect the actual object passed to the editor's handler.
    const copy=new ClipboardEvent('copy',{clipboardData:new DataTransfer(),bubbles:true,cancelable:true});
    document.activeElement.dispatchEvent(copy);
    if(!copy.defaultPrevented)throw Error('Expected an explicit row copy');
    const data=copy.clipboardData;
    return [data.getData('text/plain'),data.getData('text/html')];
  });
  assert.equal(copy[0],'**甲**\t[跳转](文档.md)\t');
  assert.match(copy[1],/<td>\*\*甲\*\*<\/td>/);
  await k.press('Escape');
  assert.equal(await q('tr[aria-selected=true]').count(),0);
  await k.press('Meta+l');
  await k.press('Tab');
  assert.equal(await q('tr[aria-selected=true]').count(),0);
  await q('#source').click();assert.equal(await f.inputValue(),source);
  await q('#source').click();await k.press('Escape');
  assert.equal(await q('td strong').textContent(),'甲');
  await k.press('Control+l');await q('#stats-panel').waitFor();
})
