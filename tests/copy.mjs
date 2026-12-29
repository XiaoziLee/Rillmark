import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  const value='甲 **粗体** 和 *斜体*';
  await f.fill(value);
  await f.selectText();
  const clipboard=()=>p.evaluate(()=>{
    const e=new ClipboardEvent('copy',{clipboardData:new DataTransfer(),cancelable:true,bubbles:true});
    const {clipboardData}=e;
    document.activeElement.dispatchEvent(e);
    return Object.fromEntries(clipboardData.types.map(type=>[type,clipboardData.getData(type)]));
  });
  const both=await clipboard();
  assert.equal(both['text/plain'],value);
  assert.equal(both['text/markdown'],value);
  assert.equal(both['text/html'],'<p>甲 <strong>粗体</strong> 和 <em>斜体</em></p>');
  // Exercise the actual menu without changing the OS clipboard.
  await p.evaluate(()=>{
    document.execCommand=()=>{
      const e=new ClipboardEvent('copy',{clipboardData:new DataTransfer(),cancelable:true,bubbles:true});
      document.dispatchEvent(e);
      window.copied=e.clipboardData.getData('text/plain');
      return true;
    };
  });
  await q('#selection-tools button[aria-expanded]').click();
  await q('[data-copy=plain]').click();
  assert.equal(await p.evaluate(()=>copied),'甲 粗体 和 斜体');
  assert.equal(await f.inputValue(),value);
  await k.press('Control+/');
  await f.selectText();
  assert.deepEqual(await clipboard(),{});
  const data=await p.evaluate(()=>copyRepresentations('![隐私](../x.png) <script>1</script> [文本](javascript:alert)'));
  assert(!data.html.includes('<script')&&!data.html.includes('href=')&&!data.html.includes('x.png'));
});
console.log('selected Markdown, text and HTML clipboard, explicit copy mode and source passthrough OK');
