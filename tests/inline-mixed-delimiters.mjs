import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const raw='🪐 **甲** \\(x^2\\)2 和 $\\frac{a}{b}$，同式 \\(x^2\\) 与 `\\(x\\)`。';
  await p.evaluate(text=>{
    state.inline=true;
    loadFile({name:'两组.md',text});
    draw(2);
  },raw);
  const sheet=q('.inline-sheet');
  await sheet.locator('mfrac').waitFor();
  assert.equal(await sheet.locator('msup').count(),2);
  assert.equal(await sheet.locator('code').textContent(),'\\(x\\)');
  await sheet.locator('msup').last().click();
  await q('.inline-preview msup').waitFor();
  const at=raw.indexOf('\\) 与');
  assert.equal(await f.evaluate(el=>el.selectionStart),at);
  assert.deepEqual(await sheet.locator('.inline-mark').allTextContents(),['\\(','\\)']);
  assert.equal(await sheet.locator('msup').count(),1);
  await k.insertText('+1');
  assert.equal(await f.inputValue(),raw.slice(0,at)+'+1'+raw.slice(at));
  await k.press('Control+z');assert.equal(await f.inputValue(),raw);
  await k.press('Escape');
  assert.equal(await q('#paper math').count(),3);
  const legacy='价格 $2 和 $3，**保留** $ y $';
  await p.evaluate(text=>{
    syntaxFeatures.legacy=true;
    loadFile({name:'兼容.md',text});draw(text.length);
  },legacy);
  await sheet.locator('math').last().waitFor();
  const count=await sheet.locator('math').count();
  await k.press('Escape');
  assert.equal(await q('#paper p math').count(),count);
  assert.equal(await p.evaluate(()=>serialized()),legacy);
});
console.log('Located bracket and compatibility TeX projections preserve surrounding Markdown and duplicate equation offsets');
