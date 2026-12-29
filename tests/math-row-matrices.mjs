import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const names=['matrix','pmatrix','bmatrix','Bmatrix','vmatrix','Vmatrix'];
const short=names.map(name=>'$$\\'+name+'{a&b\\cr c&d}$$');
const text=short.concat('文中 $\\pmatrix{a&b\\\\c&d}$。','`\\matrix{a&b\\cr c&d}`').join('\r\n\r\n');
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>{state.inline=true;loadFile({name:'简写矩阵.md',text})},text);
  await p.evaluate(()=>document.fonts.ready);
  const displays=q('#paper .math math');
  assert.equal(await displays.count(),6);
  for(const [i,name] of names.entries()){
    const display=displays.nth(i);
    const full='$$\\begin{'+name+'}a&b\\\\c&d\\end{'+name+'}$$';
    const expected=await p.evaluate(text=>{
      const div=document.createElement('div');div.innerHTML=call({op:'render',text,inline:true})[0].html;
      return div.querySelector('math').innerHTML;
    },full);
    assert.equal(await display.innerHTML(),expected);
    assert.deepEqual(await display.locator('mtd').allTextContents(),['a','b','c','d']);
  }
  assert.equal(await q('#paper p math mtd').count(),4);
  assert.equal(await q('#paper p code').textContent(),'\\matrix{a&b\\cr c&d}');
  await displays.nth(1).locator('mi').last().click();
  assert.equal(await f.inputValue(),short[1]);
  const wrong=short[1].replace('c&d','c&\\bad');
  await f.fill(wrong);await q('.tex-issue').click();
  assert.equal(await f.evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd)),'\\bad');
  await k.insertText('d');
  assert.equal(await q('.equation-preview mtr').count(),2);
  await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),text);
  const dl=p.waitForEvent('download');await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await dl).path(),'utf8');
  const count=await p.evaluate(html=>new DOMParser().parseFromString(html,'text/html').querySelectorAll('math mtd').length,html);
  assert.equal(count,28);
});
console.log('Braced matrix rows match AMS grids, retain fences, and preserve TeX in editing and HTML');
