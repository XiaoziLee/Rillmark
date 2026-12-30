import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';

await test(async(p,k,f,q)=>{
  const {cell,expect,open,select,menu}=await macCells(p,k,q);
  const expr='\\frac{a}{b}',formula='$'+expr+'$';
  const source='月🌙\\|光<BR />**R** '+formula+' / '+formula+' / \\('+expr+'\\).';
  const plain=source.replace('\\|','|').replace('<BR />','\n');
  await p.evaluate(()=>{state.inline=true});
  for(const mode of ['short','dense','fragment','paged']){
    const check=await open(mode,source);
    const at=plain.indexOf(expr,plain.indexOf(expr)+1);
    await k.press('Escape');
    const denominator=q('#paper tbody tr').last().locator('mfrac').nth(1).locator('mi').last();
    await denominator.click();
    await expect(plain,at,at+expr.length);await check(source);
    await k.insertText('z^3');
    const edited=source.replace(' / '+formula,' / $z^3$');
    await check(edited);
    await menu('undo');await expect(plain,at,at+expr.length);await check(source);
    await menu('redo');await check(edited);
    await select(plain.length-expr.length+3);
    const view=q('.mac-cell-sheet');
    await p.waitForFunction(()=>document.querySelectorAll('.mac-cell-sheet mfrac').length===2);
    const r=await view.locator('mfrac').last().locator('mi').last().boundingBox();
    await p.mouse.click(r.x+r.width/2,r.y+r.height/2);
    const last=plain.lastIndexOf(expr)-expr.length+3;
    await expect(plain.replace(' / '+formula,' / $z^3$'),last,last+expr.length);
    await k.insertText('q');
    await check(edited.replace('\\('+expr+'\\)','\\(q\\)'));
    assert.equal(await cell.evaluate(el=>el.value.slice(el.selectionStart,el.selectionStart+2)),'\\)');
  }
});
console.log('Mac cells select only the clicked TeX body across decoded breaks, repeated fractions, undo and paged rows');
