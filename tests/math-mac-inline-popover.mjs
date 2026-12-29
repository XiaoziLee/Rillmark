import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const settle=()=>p.evaluate(async()=>{
    await document.fonts.ready;
    for(let i=0;i<3;i++)await new Promise(r=>requestAnimationFrame(r));
  });
  const following=()=>q('#paper .block').last().evaluate(el=>el.getBoundingClientRect().top);
  const check=async (up=false)=>{
    await settle();
    const data=await p.evaluate(()=>{
      const bar=active.node.querySelector('.mac-tex-float'),code=active.node.querySelector('.mac-inline-tex');
      const box=bar.getBoundingClientRect(),r=code.getBoundingClientRect(),frame=scrollPane.getBoundingClientRect();
      const tip=box.left+parseFloat(bar.style.getPropertyValue('--tip'));
      return [getComputedStyle(bar).position,Math.abs(tip-r.left-r.width/2)<1,
        box.left>=frame.left&&box.right<=frame.right+1,box.top>=frame.top-1&&box.bottom<=frame.bottom+1,
        box.width<160,box.bottom<r.top,box.top>r.bottom,scrollPane.scrollWidth-scrollPane.clientWidth];
    });
    assert.deepEqual(data,['absolute',true,true,true,true,up,!up,0]);
  };
  for(const head of ['','### ','> ','- [ ] ']){
    const text='一段说明。\n\n'+head+'**距离** 是 \\(x\\)，下一项是 \\(y\\)。\n\n读到这里。';
    await p.evaluate(text=>loadFile({name:'浮窗.md',text}),text);
    await settle();const y=await following();
    await q('#paper math').first().click();await check();
    assert.ok(Math.abs(await following()-y)<1,head);
    await k.press('ArrowRight');await k.insertText('+\\frac{1}{2}');
    await check();assert.equal(await q('.mac-tex-float mfrac').count(),1);
    assert.ok(Math.abs(await following()-y)<1,head);
    await k.press('Meta+z');await check();
    await q('.mac-tex-float').hover();await settle();
    await q('.inline-math-tools .equation-done').click();
    assert.equal(await q('.mac-tex-float').count(),0);
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }
  const text='之前的段落。\n\n'.repeat(12)+'已经有 \\(x\\) 个了。\n\n'+'之后的段落。\n\n'.repeat(12);
  await p.evaluate(text=>loadFile({name:'滚动.md',text}),text);
  const pin=where=>p.evaluate(where=>{
    const r=paper.querySelector('.mac-inline-tex,math').getBoundingClientRect(),view=scrollPane.getBoundingClientRect();
    scrollPane.scrollTop+=r.top-(where==='top'?view.top+30:view.bottom-42);
  },where);
  await pin('bottom');await settle();
  const b=await q('math').first().boundingBox();
  await p.mouse.click(b.x+b.width/2,b.y+b.height/2);
  await check(true);
  await pin('top');await check();
  await p.setViewportSize({width:355,height:375});await pin('top');await check();
  await k.press('Escape');
  assert.equal(await q('.mac-tex-float').count(),0);
  assert.equal(await p.evaluate(()=>serialized()),text);
},{width:740,height:470});
console.log('Mac inline previews float against the edited TeX without displacing prose, follow scrolling and stay reachable on hover');
