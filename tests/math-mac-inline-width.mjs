import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const tex='\\('+Array(10).fill('a_{1}+b_{2}').join('+')+'\\)';
  const small='\\(x_1=\\frac{3}{4}\\)';
  const sample='计算结果是（'+tex+'）。接着写下去。';
  const open=async(text,at)=>p.evaluate(async({text,at})=>{
    loadFile({name:'演算.md',text});if(at!=null)draw(at);
    await document.fonts.ready;
  },{text,at});
  async function narrow(active){
    const dims=await p.evaluate(active=>{
      const eq=paper.querySelector('math');
      const box=eq?.closest('.mac-math-strip');
      const rect=el=>el.getBoundingClientRect();
      return [scrollPane.scrollWidth-scrollPane.clientWidth,paper.scrollWidth-paper.clientWidth,
        !!box&&box.scrollWidth>box.clientWidth+100,
        !!box&&rect(box).left>=rect(paper).left-1&&rect(box).right<=rect(paper).right+1,
        !active||!!eq?.closest('.inline-sheet'),scrollPane.scrollLeft];
    },active);
    assert.deepEqual(dims,[0,0,true,true,true,0]);
  }
  for(const head of ['','### ','> ','- [ ] ']){
    for(const editing of [false,true]){
      const text=head+sample+'\n\n下面还有文字。';
      await open(text,editing?head.length+1:null);
      await narrow(editing);
      const spot=await p.evaluate(()=>{
        const eq=paper.querySelector('math'),box=eq.closest('.mac-math-strip');
        box.scrollLeft=box.scrollWidth;
        const b=eq.getBoundingClientRect(),r=box.getBoundingClientRect();
        return [b.right-4,b.top+b.height/2,box.scrollLeft,b.right<=r.right+1];
      });
      assert.ok(spot[2]>100&&spot[3]);await narrow(editing);
      await p.mouse.click(spot[0],spot[1]);await k.press('ArrowRight');
      assert.equal(await f.evaluate(el=>el.selectionStart),text.indexOf('\\)'));
      await k.insertText('+3');
      assert.equal(await p.evaluate(()=>serialized()),text.replace('\\)','+3\\)'));
      await k.press('Meta+z');
      assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
    }
  }
  // WebKit can suppress click entirely over an overflow scroller. A
  // stationary mouse tap in the expression is enough, a pan is not.
  await open(sample);
  await p.evaluate(()=>{
    const box=paper.querySelector('.mac-math-strip');
    box.scrollLeft=box.scrollWidth;
    const r=box.querySelector('math').getBoundingClientRect();
    const send=(type,dx=0)=>box.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'mouse',
      pointerId:8,clientX:r.right-12+dx,clientY:r.top+r.height/2}));
    send('pointerdown');send('pointerup',8);
    if(active)throw Error('drag opened an editor');
    send('pointerdown');send('pointercancel');send('pointerup');
    if(active)throw Error('cancel opened an editor');
    send('pointerdown');send('pointerup');
  });
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),tex.slice(2,-2));

  // A formula without adjacent punctuation must fit too. The typeset
  // font should not shrink just because the window became narrower.
  await open('先写 '+tex+' 再写');
  await narrow(false);
  const size=await q('math').evaluate(el=>el.getBoundingClientRect().width);
  await p.setViewportSize({width:1060,height:610});
  await p.evaluate(()=>paper.style.fontSize='16px');
  assert.ok(await q('math').evaluate((m,w)=>{
    const box=m.closest('.mac-math-strip');
    return Math.abs(m.getBoundingClientRect().width-w)<1&&box.scrollWidth<=box.clientWidth+1;
  },size));
  // Check the baseline of an ordinary small inline fraction against
  // exactly the same unwrapped MathML.
  for(const at of [null,1]){
    await open('看看 '+small+'。',at);
    const drift=await p.evaluate(()=>{
      const m=paper.querySelector('math'),box=m.closest('.mac-math-strip');
      const range=document.createRange();
      range.selectNodeContents(m.closest('.inline-sheet,p').firstChild);
      const measure=()=>m.getBoundingClientRect().top-range.getBoundingClientRect().top;
      const before=measure();box.replaceWith(...box.childNodes);
      return Math.abs(measure()-before);
    });
    assert.ok(drift<.7,'baseline shift '+drift);
  }
},{width:430,height:580});
console.log('Wide Mac inline equations pan locally, leave body width and small baselines intact and remain editable after a pan');
