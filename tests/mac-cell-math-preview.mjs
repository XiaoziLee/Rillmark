import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';
import {startPreedit} from './helpers/preedit.mjs';

await test(async(p,k,f,q)=>{
  const {cell,open,expect,menu,select}=await macCells(p,k,q);
  await p.evaluate(()=>state.inline=true);
  const preview=q('.inline-math-tools .inline-preview'),done=q('.inline-math-tools .equation-done');
  const settled=()=>p.evaluate(async()=>{
    await document.fonts.ready;
    for(let n=0;n<3;n++)await new Promise(r=>requestAnimationFrame(r));
  });
  for(const mode of ['short','dense','fragment','paged']){
    const raw='风🌙\\|光<BR />**A** $x^2$ / \\(y_2\\).',value=raw.replace('\\|','|').replace('<BR />','\n');
    const at=value.indexOf('x^2');
    const check=await open(mode,raw);
    const frame=()=>cell.evaluate(el=>{
      const r=el.closest('tr').getBoundingClientRect();
      return [r.top,r.height];
    });
    await settled();
    const resting=await frame();
    await select(at,at+3);
    await preview.waitFor();
    assert.equal(await preview.locator('msup').textContent(),'x2');
    await settled();
    assert.deepEqual(await frame(),resting);
    await k.insertText('\\frac{a}{b}');await preview.locator('mfrac').waitFor();
    assert.equal(await q('.mac-cell-sheet msub').textContent(),'y2');
    await check(raw.replace('x^2','\\frac{a}{b}'));
    await settled();
    assert.deepEqual(await frame(),resting);
    await preview.hover();await done.click();
    await expect(value.replace('x^2','\\frac{a}{b}'),at+12);
    assert.equal(await preview.count(),0);
    await menu('undo');await expect(value,at,at+3);await check(raw);
    assert.equal(await preview.locator('msup').textContent(),'x2');
    const ime=await startPreedit(p);
    await ime.compose('z');assert.equal(await preview.count(),0);await check(raw);
    await ime.commit('z');await check(raw.replace('x^2','z'));
    assert.equal(await preview.locator('mi').textContent(),'z');
    await k.press('Escape');assert.equal(await preview.count(),0);
  }
  const check=await open('short','**Note** $x+\\zznotreal$ / $x^2$');
  await select(13);
  await preview.locator('.tex-issue').click();
  assert.equal(await cell.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'\\zznotreal');
  await check('**Note** $x+\\zznotreal$ / $x^2$');
  await k.insertText('y');assert.equal(await preview.locator('math').textContent(),'x+y');
  await k.press('Shift+Tab');assert.equal(await preview.count(),0);
  await k.press('Tab');assert.equal(await preview.count(),0);

  const header='| Station '.repeat(16)+'| End |\n'+'| --- '.repeat(17)+'|\n';
  const text='A paragraph.\n\n'.repeat(13)+header+
    '| Clear '.repeat(16)+'| $x^2$ |\n\n'+'More below.\n\n'.repeat(14);
  await p.setViewportSize({width:425,height:420});
  await p.evaluate(text=>loadFile({name:'Place.md',text}),text);
  const target=q('tbody tr math').last();
  await target.scrollIntoViewIfNeeded();await target.click();
  const pin=async bottom=>{
    await cell.evaluate((el,down)=>{
      const r=el.getBoundingClientRect(),frame=scrollPane.getBoundingClientRect();
      scrollPane.scrollTop+=down?r.bottom-frame.bottom+9:r.top-frame.top-36;
    },bottom);
    await settled();
    const boxes=await p.evaluate(()=>{
      const a=document.querySelector('.mac-tex-float').getBoundingClientRect();
      const b=document.querySelector('.mac-inline-tex').getBoundingClientRect(),c=scrollPane.getBoundingClientRect();
      return [a.width>20,a.left>=c.left-1,a.right<=c.right+1,a.top>=c.top-1,a.bottom<=c.bottom+1,
        a.bottom<b.top,a.top>b.bottom];
    });
    assert.deepEqual(boxes,[true,true,true,true,true,bottom,!bottom]);
  };
  await pin(true);await pin(false);
  assert.ok(await cell.evaluate(el=>el.closest('.grid-scroll').scrollLeft>0));
  await cell.evaluate(el=>el.closest('.grid-scroll').scrollLeft=0);await settled();
  assert.equal(await preview.isVisible(),false);
  await cell.evaluate(el=>el.closest('.grid-scroll').scrollLeft=9999);await settled();
  assert.equal(await preview.isVisible(),true);
  await p.evaluate(()=>loadFile({name:'Next.md',text:'Another page.'}));
  assert.equal(await preview.count(),0);
},{width:924,height:610});
console.log('Mac cell TeX preview follows the visible column, survives undo and never moves text or enters the file');
