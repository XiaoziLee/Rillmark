import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await k.insertText('🪐 abc **汉字示例** xyz');
  await k.press('Escape');
  const [x,y]=await q('p strong').evaluate(el=>{
    const range=new Range();
    range.setStart(el.firstChild,1);
    range.setEnd(el.firstChild,2);
    const r=range.getBoundingClientRect();
    return [r.x+1,r.y+4];
  });
  await p.mouse.click(x,y);
  await k.insertText('【加】');
  assert.equal(await f.inputValue(),'🪐 abc **汉【加】字示例** xyz');
});
console.log('position click inside a styled Chinese span OK');
