import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';

await test(async(p,k,f,q)=>{
  const {open,expect,menu,select,cell}=await macCells(p,k,q);
  await p.evaluate(()=>state.inline=true);
  const list=q('.math-completions'),option=list.locator('[aria-selected=true]');
  const picked=()=>cell.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd));
  for(const mode of ['short','dense','fragment','paged']){
    const before='月🌙\\|光<BR />$x$ **N** $',after='$ / $z$';
    const at=before.replace('\\|','|').replace('<BR />','\n').length;
    const source=body=>before+body+after;
    const visible=body=>source(body).replace('\\|','|').replace('<BR />','\n');
    const check=await open(mode,source('x'));
    await select(at,at+1);await q('.inline-preview math').waitFor();
    await k.type('\\fr');await list.waitFor();
    assert.equal(await option.getAttribute('aria-label'),'\\frac 分式');
    assert.equal(await cell.getAttribute('aria-controls'),'math-options');
    const box=await list.boundingBox(),code=await q('.mac-inline-tex').boundingBox();
    assert.ok(box.y>code.y+code.height||box.y+box.height<=code.y);
    await check(source('\\fr'));
    const old=await option.elementHandle();
    await k.press('Tab');await expect(visible('\\frac{a}{b}'),at+6,at+7);
    await check(source('\\frac{a}{b}'));
    assert.equal(await cell.getAttribute('aria-controls'),null);
    await menu('undo');await check(source('\\fr'));await expect(visible('\\fr'),at+3);
    await menu('redo');await expect(visible('\\frac{a}{b}'),at+6,at+7);
    // Re-enter the command so the nested slot chain starts in a fresh edit.
    await menu('undo');await k.press('Backspace');await k.type('r');
    await option.click();assert.equal(await picked(),'a');
    await k.type('\\sq');await option.locator('msqrt').waitFor();
    await k.press('Enter');assert.equal(await picked(),'x');
    await k.type('n');await k.press('Tab');assert.equal(await picked(),'b');
    await k.press('Shift+Tab');assert.equal(await picked(),'n');
    await k.press('Tab');await k.type('d');await k.press('Tab');
    const final='\\frac{\\sqrt{n}}{d}';
    await check(source(final));await expect(visible(final),at+final.length);
    assert.equal(await q('.inline-preview mfrac msqrt').textContent(),'n');
    assert.deepEqual(await q('.mac-cell-sheet math').allTextContents(),['x','z']);
    await k.press('Shift+Tab');
    assert.equal(await list.count(),0);
    await old.evaluate(button=>button.click());await check(source(final));
    await old.dispose();
  }
  const check=await open('short','A \\(t\\) B');
  await select(4,5);await q('.inline-preview math').waitFor();
  await k.press('Alt+ArrowDown');await q('.math-templates').waitFor();
  await k.press('Enter');assert.equal(await picked(),'b');
  await check('A \\(\\frac{t}{b}\\) B');
  await k.type('2');await k.press('Tab');await k.press('Alt+ArrowDown');
  await k.press('Escape');await check('A \\(\\frac{t}{2}\\) B');
  assert.equal(await q('.math-templates').count(),0);
  assert.equal(await q('.inline-preview mfrac').textContent(),'t2');
  await k.type('+\\sq');await list.waitFor();
  await k.press('Escape');assert.equal(await list.count(),0);
  await check('A \\(\\frac{t}{2}+\\sq\\) B');
},{width:752,height:516});
console.log('Mac cell TeX completions preserve the source row and undo range through nested slots, templates and stale clicks');
