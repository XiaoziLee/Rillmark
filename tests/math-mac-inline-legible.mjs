import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const reading=formula=>formula.evaluate(async el=>{
    // Both snapshots include the screen-specific fraction rule, applied
    // before paint. Compare the complete DOM, including presentation.
    await document.fonts.ready;
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    return el.outerHTML;
  });
  const measure=async()=>p.evaluate(async()=>{
    await document.fonts.ready;
    for(let n=0;n<3;n++)await new Promise(done=>requestAnimationFrame(done));
    const math=paper.querySelector('.mac-tex-float .inline-preview math');
    const size=el=>parseFloat(getComputedStyle(el).fontSize);
    const r=math.getBoundingClientRect(),a=math.closest('.inline-preview').getBoundingClientRect();
    const frame=scrollPane.getBoundingClientRect();
    return {
      digits:[...math.querySelectorAll('mn')].map(el=>size(el)/size(math)),
      fits:r.top>=a.top-1&&r.bottom<=a.bottom+1&&r.left>=a.left-1&&r.right<=a.right+1&&
        a.top>=frame.top-1&&a.bottom<=frame.bottom+1&&scrollPane.scrollWidth===scrollPane.clientWidth,
      next:paper.lastElementChild.getBoundingClientRect().top,
      focus:document.activeElement===active.field,
    };
  });
  for(const [width,scale,scheme] of [[850,1,'light'],[365,1.4,'dark']]){
    await p.setViewportSize({width,height:570});await p.emulateMedia({colorScheme:scheme});
    for(const [tex,full] of [
      ['\\frac{3}{4}',[true,true]],
      ['x+\\frac{1}{\\sqrt{x+2}}',[true,true]],
      ['\\frac{\\frac{1}{2}}{3}',[false,false,true]],
      ['\\tfrac{3}{4}',[false,false]],
      ['a^{\\frac{3}{4}}',[false,false]],
    ]){
      const text='Here $'+tex+'$.\n\nNext paragraph.';
      await p.evaluate(({text,scale})=>{
        loadFile({name:'Fractions.md',text});
        paper.style.setProperty('--document-scale',String(scale));
      },{text,scale});
      const formula=q('#paper math').first();
      const initial=await reading(formula);
      await formula.click();
      const d=await measure();
      assert.deepEqual(d.digits.map(n=>n>.95),full,tex+JSON.stringify(d));
      assert.ok(d.fits&&d.focus,tex+JSON.stringify(d));
      await k.press('ArrowRight');await k.type('+');
      const changed=await measure();
      assert.ok(Math.abs(changed.next-d.next)<1&&changed.focus&&changed.fits);
      await k.press('Meta+z');await k.press('Escape');
      assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
      assert.equal(await reading(formula),initial);
    }
  }
});
console.log('Mac fraction previews keep full digits, nested scripts and explicit text style at normal and enlarged document scales');
