import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

await test(async(page,key,field,q)=>{
  const source='$$\n\\sum_{} a_{ij}\n$$';
  await page.evaluate(text=>{loadFile({name:'limits.md',text});draw(text.indexOf('}'))},source);
  await key.type('\\subst');
  const option=q('.math-completions [aria-selected=true]');
  assert.match(await option.textContent(),/^\\substack/);
  await key.press('Tab');
  for(const [sample,actual] of [['i=1','i=1'],['j=1','j>i']]){
    assert.equal(await field.evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd)),sample);
    await key.type(actual);
    await key.press('Tab');
  }
  const edited=source.replace('{}','{\\substack{i=1\\\\j>i}}');
  assert.equal(await field.inputValue(),edited);
  const limits=q('.equation-preview munder mtable');
  assert.equal(await limits.locator('mtr').count(),2);
  await page.evaluate(()=>document.fonts.ready);
  const bounds=await limits.evaluate(table=>{
    const rect=e=>e.getBoundingClientRect();
    const [a,b]=[...table.children].map(rect);
    const op=table.previousElementSibling;
    return {gap:b.y-a.bottom,center:rect(table).x+rect(table).width/2-rect(op).x-rect(op).width/2,
      size:parseFloat(getComputedStyle(table.querySelector('mi')).fontSize)/parseFloat(getComputedStyle(op).fontSize)};
  });
  assert.ok(bounds.gap>=-1&&Math.abs(bounds.center)<1&&bounds.size<.85,JSON.stringify(bounds));
  await q('.equation-done').click();
  assert.equal(await page.evaluate(()=>state.text),edited);
  const download=page.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await download).path(),'utf8');
  assert.match(html,/<munder>.*<mtable displaystyle="false" scriptlevel="1">/);
  assert.equal(html.match(/<mtr>/g)?.length,2);
  assert.equal(await page.evaluate(()=>state.text),edited);
});
console.log('AMS substack nested in a sum, live Tab stops, centered script rows and standalone HTML OK');
