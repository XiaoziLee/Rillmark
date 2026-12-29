import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(page,key,field,q)=>{
  const load=async(body,tail='')=>page.evaluate(({body,tail})=>{
    loadFile({name:'end.md',text:'$$\n'+body+tail+'\n$$'});
    draw(3+body.length);
  },{body,tail});
  const chosen=q('.math-completions [aria-selected=true]');
  const nested='\\begin{equation}\n\\begin{split}\nx&=a+b\\\\\n&=c\n';
  await load(nested);
  await key.type('\\end');
  assert.match(await chosen.textContent(),/^\\end\{split\}/);
  await key.type('{sp');await key.press('Tab');
  await key.type('\\end{');
  assert.match(await chosen.textContent(),/^\\end\{equation\}/);
  await key.press('Enter');
  assert.equal(await field.inputValue(),'$$\n'+nested+'\\end{split}\\end{equation}\n$$');
  assert.equal(await q('.equation-preview mtable').count(),2);
  await key.press('Control+z');
  assert.equal(await field.inputValue(),'$$\n'+nested+'\\end{split}\\end{\n$$');
  const star='\\begin{align*}x&=y % \\begin{cases}\n';
  await load(star,'}');
  await key.type('\\end{align*');
  await key.press('Tab');
  assert.equal(await field.inputValue(),'$$\n'+star+'\\end{align*}\n$$');
  assert.equal(await q('.equation-preview math').count(),1);
  for(const raw of ['x=1','\\\\begin{pmatrix}x','% \\begin{cases}\n','\\begin{unknown}x',
    '\\begin{align}\\end{equation}', '\\begin{align}x\\end{align}']){
    await load(raw);await key.type('\\end{');
    assert.equal(await chosen.count(),0,raw);
  }
  await load('\\begin{cases}x','\\end{cases}');
  await key.type('\\end{');
  assert.equal(await chosen.count(),0);
  await load('\\begin{cases}x');
  await key.type('\\end{ma');
  assert.equal(await chosen.count(),0);
});
console.log('Nested TeX end completion matches the nearest supported opener and ignores comments, escapes or duplicates OK');
