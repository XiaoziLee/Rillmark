import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';

await test(async(p,k,f,q)=>{
  const {select,expect,open,menu}=await macCells(p,k,q);
  const math=()=>menu('inlineMath');
  const context=async()=>{
    await k.press('Shift+F10');
    await q('.grid-menu').getByText('插入行内公式',{exact:true}).click();
  };
  const view=q('.mac-cell-sheet');
  for(const mode of ['short','dense','fragment','paged']){
    await p.evaluate(()=>{state.inline=false;document.querySelector('#inline').setAttribute('aria-pressed','false')});
    const raw='🌙\\|晨光<BR />x^2。',plain='🌙|晨光\nx^2。',start=plain.indexOf('x');
    const check=await open(mode,raw);
    await select(start,start+3);await context();
    await expect(plain.replace('x^2','$x^2$'),start+1,start+4,'backward');
    assert.equal(await q('#inline').getAttribute('aria-pressed'),'true');
    await check(raw.replace('x^2','$x^2$'));
    await math();await expect(plain,start,start+3,'backward');await check(raw);
    await menu('undo');await expect(plain.replace('x^2','$x^2$'),start+1,start+4,'backward');
    await select(start+5);assert.equal(await view.locator('msup').textContent(),'x2');
    await select(start+2);await math();await expect(plain,start+1);await check(raw);
    await select(plain.length);await context();
    assert.deepEqual(await view.locator('.mac-style-hint').evaluateAll(nodes=>nodes.map(x=>x.dataset.marker)),['$','$']);
    await check(raw);
    await k.insertText('\\frac{1}{2}');await check(raw+'$\\frac{1}{2}$');
    await k.press('ArrowRight');
    assert.equal(await view.locator('mfrac').count(),1);
    await menu('undo');await expect(plain,plain.length);await check(raw);
  }
  const raw='\\(x^2\\) <BR> \x60abc\x60 [天空](sky.md) $y^2$';
  const plain=raw.replace('<BR>','\n'),check=await open('short',raw);
  for(const part of ['abc','sky','^2$','x^','\n']){
    const at=plain.indexOf(part);await select(at,at+part.length);await math();await check(raw);
  }
  await select(2,5);await math();await check(raw.replace('\\(x^2\\)','x^2'));
  await expect(plain.replace('\\(x^2\\)','x^2'),0,3,'backward');
});
console.log('Mac cell formula commands keep real selections, insert no example text, and unwrap both TeX delimiters');
