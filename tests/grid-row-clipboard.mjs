import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const source='| 名 | 引用 | 其他 | 备注 |\n|:---|:---:|---:|---|\n| A\tB | "照原样" | 甲\\|乙 | |\n| 待粘 | X | Y | Z |';
  const cells=['A\tB','"照原样"','甲|乙',''];
  await p.evaluate(text=>loadFile({name:'普通表.md',text}),source);
  await q('td').nth(1).click();
  await k.press('Control+l');
  const values=row=>q('.grid-editor tr').nth(row).locator('input').evaluateAll(fields=>fields.map(el=>el.value));
  assert.deepEqual(await values(1),cells);
  const copy=await p.evaluate(()=>{
    const ev=new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:new DataTransfer()});
    document.activeElement.dispatchEvent(ev);
    const text=ev.clipboardData.getData('text/plain');
    const html=document.createElement('template');
    html.innerHTML=ev.clipboardData.getData('text/html');
    return {text,html:[...html.content.querySelectorAll('td')].map(el=>el.textContent),accepted:ev.defaultPrevented};
  });
  assert.ok(copy.accepted);
  assert.deepEqual(copy.html,cells);
  assert.equal(copy.text,'"A\tB"\t"""照原样"""\t甲|乙\t');
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),[source,false]);
  await q('input[data-row="2"][data-col="0"]').click();
  await p.evaluate(text=>{
    const ev=new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:new DataTransfer()});
    ev.clipboardData.setData('text/plain',text);
    document.activeElement.dispatchEvent(ev);
    if(!ev.defaultPrevented)throw Error('expected TSV paste');
  },copy.text);
  assert.deepEqual(await values(2),cells);
  assert.deepEqual(await values(1),cells);
  await k.press('Escape');await k.press('Control+z');
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),[source,false]);
});
console.log('Quoted tabs, literal quotes, pipes and an empty final cell survive a full Markdown row copy and paste');
