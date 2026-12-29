import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  const paste=html=>f.evaluate((el,html)=>{
    const data=new DataTransfer();data.setData('text/html',html);data.setData('text/plain','预备');
    return el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,cancelable:true,bubbles:true}));
  },html);
  assert.equal(await paste('<table><tr><td colspan="2">总计</td></tr></table>'),true);
  assert.equal(await paste('<table><thead><tr><th>项目</th><th style="text-align:right">量</th></tr></thead><tbody><tr><td>A|B</td><td><b>2</b></td></tr></tbody></table>'),false);
  await k.press('Escape');
  assert.equal(await q('td').first().textContent(),'A|B');
  assert.equal(await q('td strong').textContent(),'2');
  assert.equal(await q('td').last().evaluate(el=>getComputedStyle(el).textAlign),'right');
  const md=await p.evaluate(()=>state.text);
  assert.equal(md,'| 项目 | 量 |\n| --- | ---: |\n| A\\|B | **2** |');
  await k.press('Control+z');
  assert.equal(await f.inputValue(),'');
});
console.log('HTML table paste preserves alignment, escaped pipes, inline bold and a single undo');
