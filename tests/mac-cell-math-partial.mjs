import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';

await test(async(p,k,f,q)=>{
  const {open,expect,select}=await macCells(p,k,q);
  // Check the explicitly unfinished group with auto-pairing disabled.
  await p.evaluate(()=>{state.inline=true;pairSettings.bracket=false});
  const preview=q('.inline-preview');
  for(const mode of ['short','fragment','paged'])for(const [a,b] of [['$','$'],['\\(','\\)']]){
    const left='🌙\\|光<Br />**N** $y$ / '+a,right=b+' / $z$.';
    const whole=body=>left+body+right;
    const visible=body=>whole(body).replace('\\|','|').replace('<Br />','\n');
    const at=visible('').length-right.length;
    const check=await open(mode,whole('a^2'));
    const verify=async body=>{
      await check(whole(body));await expect(visible(body),at+body.length);
      assert.equal(await q('.mac-cell-sheet strong').textContent(),'N');
      assert.deepEqual(await q('.mac-cell-sheet math').allTextContents(),['y','z']);
      assert.equal(await q('.mac-cell-sheet .inline-caret').count(),1);
      assert.equal(await preview.isVisible(),true,mode+' '+whole(body));
    };
    await select(at,at+3);await preview.locator('msup').waitFor();
    await k.press('Backspace');await verify('');
    assert.equal(await preview.textContent(),'输入公式…');
    await k.press('Meta+z');await check(whole('a^2'));await expect(visible('a^2'),at,at+3);
    await k.press('Delete');await verify('');
    await k.press('Backslash');await verify('\\');
    assert.equal(await preview.textContent(),'输入 TeX 命令…');
    await k.press('Backspace');await verify('');
    await k.type('\\frac{');await verify('\\frac{');
    assert.equal(await preview.locator('.tex-issue').count(),1);
    await k.type('a}{b}');await verify('\\frac{a}{b}');
    assert.equal(await preview.locator('mfrac').textContent(),'ab');
    await k.press('Escape');assert.equal(await preview.count(),0);
    const plain=await open(mode,whole(''));
    await select(at);await plain(whole(''));
    assert.equal(await preview.count(),0);
  }
});
console.log('Only an established Mac cell equation survives clearing, a pending slash and an unfinished argument');
