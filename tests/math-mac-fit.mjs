import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const expr=String.raw`E=\frac{1}{2}mv^2+mgh=\frac{1}{2}m(v_x^2+v_y^2)+mgh`;
  const source='$$\n'+expr+'\n$$';
  const setWidth=width=>p.setViewportSize({width,height:690});
  const measure=async()=>{
    return p.evaluate(async()=>{
      await document.fonts.ready;
      for(let i=0;i<6;i++)await new Promise(resolve=>requestAnimationFrame(resolve));
      const m=paper.querySelector('math[display=block]'),box=m.parentElement;
      const r=box.getBoundingClientRect(),tag=m.querySelector('mtext').getBoundingClientRect(),
        start=m.querySelector('mi').getBoundingClientRect(),last=Array.from(m.querySelectorAll('mi')).at(-1).getBoundingClientRect();
      return {left:start.left-r.left,right:r.right-tag.right,gap:tag.left-last.right,
        label:m.querySelector('mtext').textContent,fit:box.scrollWidth<=box.clientWidth+1&&m.scrollWidth<=m.clientWidth+1,
        size:parseFloat(getComputedStyle(m).fontSize)/parseFloat(getComputedStyle(box).fontSize),
        overflow:scrollPane.scrollWidth-scrollPane.clientWidth,tight:box.classList.contains('mac-tex-tight'),
        attr:m.getAttribute('style'),top:tag.top+tag.height/2-r.top,height:r.height};
    });
  };
  const expectFit=async compact=>{
    const a=await measure();
    assert.ok(a.fit&&a.left>1&&a.right>1&&a.gap>2&&a.overflow<2,JSON.stringify(a));
    assert.equal(a.label,'(1)');assert.equal(a.attr,null);
    assert.ok(Math.abs(a.top-a.height/2)<6,JSON.stringify(a));
    assert.ok(compact?a.size>=.95&&a.size<1.3:Math.abs(a.size-1.33)<.01,JSON.stringify(a));
    return a;
  };
  await setWidth(800);
  await p.evaluate(text=>loadFile({name:'机械能.md',text}),source);
  await expectFit(false);
  await setWidth(365);
  const reading=await expectFit(true);
  await q('#paper math mi').first().click();
  const editing=await expectFit(true);
  assert.ok(Math.abs(reading.size-editing.size)<.02);
  await setWidth(800);await expectFit(false);
  await setWidth(365);await expectFit(true);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty,document.activeElement===active.field]),[source,false,true]);
  // Do not wait for a second resize event on each new source character.
  const frames=await f.evaluate(async el=>{
    const sizes=[];
    for(const letter of ['y','z','t']){
      const from=el.value.indexOf('=')-1;
      el.setRangeText(letter,from,from+1,'end');
      el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:letter}));
      await new Promise(requestAnimationFrame);
      const m=paper.querySelector('.equation-preview>math');
      sizes.push(parseFloat(getComputedStyle(m).fontSize)/parseFloat(getComputedStyle(m.parentNode).fontSize));
    }
    return sizes;
  });
  assert.ok(frames.every(n=>Math.abs(n-editing.size)<.05),JSON.stringify(frames));
  await p.evaluate(text=>{loadFile({name:'机械能.md',text});draw(4)},source);
  await k.press('Meta+a');await k.insertText('x');
  await expectFit(false);
  await k.press('Meta+z');await expectFit(true);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[source,false]);

  // Preserve the author’s chosen zoom and keep far wider displays
  // scrollable. The equation may scroll, never the page or the textarea.
  await p.evaluate(()=>{
    const text='$$\n'+'a+'.repeat(100)+'z\\tag{末}\n$$';
    loadFile({name:'长式.md',text});draw(6);paper.style.setProperty('--document-scale','1.25');
  });
  const wide=await measure();assert.ok(!wide.fit&&wide.size>=.95&&wide.overflow<2&&wide.left>0,JSON.stringify(wide));
  await p.evaluate(()=>{
    const box=paper.querySelector('.equation-preview'),math=box.querySelector('math');
    box.scrollLeft=box.scrollWidth;math.scrollLeft=math.scrollWidth;
  });
  const end=await measure();assert.ok(end.right>1&&end.label==='(末)'&&end.gap>1,JSON.stringify(end));
  assert.ok(await p.evaluate(()=>!dirty&&active.field.selectionStart===6));
});
