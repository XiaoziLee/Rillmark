import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const first=String.raw`$$
\text{若 $x^2>0$，则 $\sqrt{x}=\frac{a}{b}$。}^2
$$`;
const second=String.raw`$$p_{\text{if $i=0$}} + q_{u_{\text{when $j=1$}}}$$`;
const third=String.raw`$$\text{A \& B: \$8, $x<y$ and $z_{i+1}$!}$$`;
const comparison=String.raw`$$\text{$\frac{A}{g}$}+\frac{A}{g}$$`;
const text=[first,second,comparison,third].join('\r\n\r\n');
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'嵌入公式.md',text}),text);
  const blocks=q('#paper math[display=block]');
  assert.equal(await blocks.count(),4);
  assert.equal(await blocks.first().locator('mrow[displaystyle=true][scriptlevel="0"]').count(),2);
  assert.equal(await blocks.first().locator('msup').count(),2);
  assert.equal(await blocks.first().locator('msqrt').count(),1);
  assert.equal(await blocks.first().locator('mfrac').count(),1);
  await p.evaluate(()=>document.fonts.ready);
  const pair=await blocks.nth(2).locator('mfrac').evaluateAll(nodes=>nodes.map(e=>{
    const b=e.getBoundingClientRect();return [b.top,b.width,b.height];
  }));
  assert.equal(pair.length,2);
  assert.ok(pair[0].every((n,i)=>Math.abs(n-pair[1][i])<.5),JSON.stringify(pair));
  const sizes=await blocks.nth(1).locator('mrow[scriptlevel]').evaluateAll(el=>el.map(e=>parseFloat(getComputedStyle(e).fontSize)));
  assert.equal(sizes.length,2);
  assert.ok(sizes[1]<sizes[0]&&sizes[0]>0,JSON.stringify(sizes));
  assert.ok((await blocks.last().textContent()).replace(/\u00a0/g,' ').includes('A & B: $8, x<y'));
  await blocks.first().locator('msqrt').click();
  assert.equal(await f.inputValue(),first);
  await f.fill(first.replace('\\sqrt','\\wrong'));
  await q('.tex-issue').click();
  assert.equal(await f.evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd)),'\\wrong');
  await k.insertText('\\sqrt');
  assert.equal(await q('.equation-preview msqrt').count(),1);
  await k.press('Control+z');
  assert.equal(await f.inputValue(),first.replace('\\sqrt','\\wrong'));
  await k.press('Control+z');
  await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),text);
  for(const format of ['plain','html']){
    const saved=p.waitForEvent('download');
    await q('#export').click();await q('#export-'+format).click();
    const html=await readFile(await (await saved).path(),'utf8');
    assert.ok(html.includes('<msqrt>')&&html.includes('<mfrac>')&&html.includes('scriptlevel="2"'));
    assert.ok(!html.includes('math-error">'));
  }
});
console.log('TeX text accepts nested inline math in display and script styles without disturbing diagnostics or source');
