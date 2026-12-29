import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const text='动能与势能\n\n$$\nE=\\frac{1}{2}mv^2\n  +U(x)\n$$\n\n下一段';
  const frame=()=>q('#paper math[display=block]').evaluate(math=>{
    const r=n=>n.getBoundingClientRect(),box=r(math.parentElement);
    const core=r(math.querySelector('.rm-display-body'));
    const tag=r(math.querySelector('mtr > mtd:last-child mtext'));
    const half=(box.left+box.right)/2;
    return [half-(core.left+core.right)/2,box.right-tag.right,tag.left-core.right,
      parseFloat(getComputedStyle(math).fontSize),paper.scrollWidth-paper.clientWidth];
  });
  for(const [width,colorScheme] of [[960,'light'],[610,'dark']]){
    await p.setViewportSize({width,height:760});await p.emulateMedia({colorScheme});
    await p.evaluate(async text=>{loadFile({name:'分式.md',text});await document.fonts.ready},text);
    const reading=await frame();
    await q('#paper mfrac').click();
    const editing=await frame();
    for(const row of [reading,editing]){
      const [shift,gutter,clearance,size,spill]=row;
      assert.ok(Math.abs(shift)<2&&gutter>10&&clearance>8&&size>20&&spill<=1,JSON.stringify(row));
    }
    assert.ok(reading.every((n,i)=>Math.abs(n-editing[i])<1.1),JSON.stringify({reading,editing}));
    if(process.env.RILLMARK_MATH_SHOTS)await q('#paper .block.editing').screenshot({
      path:'test-results/mac-axis-'+colorScheme+'.png',animations:'disabled'});
    await k.press('Escape');assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }
});
console.log('Mac display math keeps the same centered fraction, optical size and tag inset when the source opens');
