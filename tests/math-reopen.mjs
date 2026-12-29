import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
const cells=Array.from({length:12},(_,r)=>Array.from({length:8},(_,c)=>'a_{'+(r+1)+','+(c+1)+'}').join(' & '));
const matrix='\\begin{bmatrix}\n'+cells.join(' \\\\\n')+'\n\\end{bmatrix}';
const sample=body=>'$$\n'+body+'\n$$';
const prefix='\\text{`ab`} + ';
const raw=sample(prefix+matrix);
const corrected=sample(prefix+'\\frac{a}{\\sqrt{b}} + '+matrix);
const error=sample(prefix+'\\frac{a}{'+matrix);
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'公式校对.md',text}),raw);
  assert.equal(await q('#paper mtr').count(),12);
  await q('#paper mtd').first().click();
  assert.equal(await f.inputValue(),raw);
  await f.fill(error);
  assert.equal(await q('.equation-preview math').count(),0);
  assert.match(await q('.equation-preview').textContent(),/保留/);
  await f.fill(corrected);await f.fill(error);await f.fill(corrected);
  assert.equal(await q('.equation-preview mtd').count(),96);
  assert.equal(await q('.equation-preview mfrac').count(),1);
  await k.press('Control+z');assert.equal(await f.inputValue(),error);
  await k.press('Control+z');assert.equal(await f.inputValue(),corrected);
  assert.equal(await q('.equation-preview msqrt').count(),1);
  await q('.equation-done').click();
  const download=p.waitForEvent('download');await q('#save').click();
  const file=await readFile(await (await download).path());
  assert.equal(file.toString(),corrected);
  await p.reload();await q('body[data-ready]').waitFor();
  const picker=p.waitForEvent('filechooser');await q('#open').click();
  await (await picker).setFiles({name:'公式校对.md',mimeType:'text/markdown',buffer:file});
  await q('#paper math').waitFor();assert.equal(await q('#paper mtd').count(),96);
  // A TeX text-mode backtick becomes a left quote in the typeset result.
  // The Markdown source and downloaded file must still contain ASCII ticks.
  assert.equal(await q('#paper mtext').first().textContent(),'‘ab‘');
  await q('#source').click();assert.equal(await f.inputValue(),corrected);
  assert.equal(await p.evaluate(()=>dirty),false);
},{width:460,height:810});
