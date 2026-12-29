import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const sample=String.raw`\ce{CH4 + 2 $\left( \ce{O2 + 79/21 N2} \right)$}`;
const first='$$\n'+sample+'\n$$';
const doc=[first,'中文 $'+sample+'$，水 $\\ce{0.5 H2O}$，氧 $\\ce{1/2 O2}$ 和 $\\ce{(1/2) O2}$。','`'+sample+'`','$$\\ce{1//2 H2}$$'].join('\n\n');
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'反应式.md',text}),doc.replaceAll('\n','\r\n'));
  await q('#inline').click();
  const math=q('#paper math');
  assert.equal(await math.count(),5);
  for(const i of [0,1]){
    const molecule=math.nth(i);
    assert.deepEqual(await molecule.locator('msub').allTextContents(),['H4','O2','N2']);
    assert.deepEqual(await molecule.locator('mfrac > mn').allTextContents(),['79','21']);
    assert.equal(await molecule.locator('mo').filter({hasText:'+'}).count(),2);
  }
  assert.match(await math.nth(2).textContent(),/0\.5/);
  assert.deepEqual(await math.nth(3).locator('mfrac > mn').allTextContents(),['1','2']);
  assert.equal(await math.nth(4).locator('mfrac').count(),0);
  assert.match(await math.nth(4).textContent(),/\(1\/2\)/);
  assert.equal(await q('#paper code').first().textContent(),sample);
  assert.match(await q('#paper').textContent(),/1\/\/2 H2/);
  await math.first().locator('mfrac').click();
  assert.equal(await f.inputValue(),first);
  await f.evaluate(el=>{const i=el.value.indexOf('79');el.setSelectionRange(i,i+2)});
  await k.insertText('80');
  assert.deepEqual(await q('.equation-preview mfrac > mn').allTextContents(),['80','21']);
  await k.press('Control+z');await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),doc.replaceAll('\n','\r\n'));
  for(const id of ['export-html','export-plain']){
    const saved=p.waitForEvent('download');
    await q('#export').click();await q('#'+id).click();
    const html=await readFile(await (await saved).path(),'utf8');
    assert.equal(html.split('<mfrac><mn>79</mn><mn>21</mn></mfrac>').length,3);
    assert.ok(html.includes('1//2 H2')&&html.includes(sample));
  }
});
console.log('Nested mhchem ratios and decimal coefficients render in displays and text, undo and export without rewriting raw source');
