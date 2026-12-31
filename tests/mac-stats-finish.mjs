import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q);
  const waitSelection=()=>p.waitForFunction(()=>/^选中 [\d,]+ 字$/.test(document.getElementById('count').textContent));
  const waitDocument=()=>p.waitForFunction(()=>{
    const value=document.getElementById('count').textContent;
    return !active&&selectedStats.selection()===null&&
      (state.large?value.includes('MiB'):/^[\d,]+ 字$/.test(value));
  });
  const text='**月亮** 和 $\\frac{f^{(3)}(0)}{3!}$，另有 $x$。\n\n结束。';
  for(const mode of ['ordinary','dense','disk']){
    await open(text,2,mode);
    await k.press('Escape');await waitDocument();
    const full=await q('#count').textContent();
    for(const action of ['escape','done','undo','pending']){
      await q('#paper .rm-frac-power').first().click();
      assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'\\frac{f^{(3)}(0)}{3!}');
      if(action!=='pending')await waitSelection();
      if(action==='undo'){
        await k.insertText('x');await k.press('Meta+z');await waitSelection();
      }
      if(action==='done'){
        await q('.mac-tex-float').hover();
        await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
        await q('.inline-math-tools .equation-done').click();
      }else await k.press('Escape');
      await waitDocument();
      if(action==='pending')await p.waitForTimeout(210);
      assert.equal(await q('#count').textContent(),full);
      assert.deepEqual(await p.evaluate(()=>[dirty,!!active,!!selectedStats.selection()]),[false,false,false]);
    }
  }
  // A paragraph may restore its original reader node without a full draw.
  await open('今天微风。远处的树叶动了。',2,'ordinary');
  await k.press('Shift+ArrowRight');await waitSelection();
  await k.press('Escape');await waitDocument();
  const displayed=await q('#count').textContent();
  assert.equal(displayed,await p.evaluate(()=>call({op:'stats',text:state.text}).words+' 字'));
  await q('#count').click();
  assert.equal(await q('#selected-count').isVisible(),false);
});
console.log('Mac Escape and Done return to document totals after selecting a formula or prose, including pending counts and Undo');
