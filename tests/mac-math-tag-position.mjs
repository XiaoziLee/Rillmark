import assert from 'node:assert/strict';
import {test,browserType} from './browser.mjs';
import {mathSeek} from './helpers/mac-math-seek.mjs';

for(const tex of ['x=1','x^2',String.raw`f(x)=\begin{cases}\dfrac{\sin x}{x} & x\ne 0 \\[5pt] 1 & x=0 \end{cases}`])await test(async(p,k,f,q)=>{
  const text='### Notes\n\n$$\n'+tex+'\n$$\n\nBelow.\n\n';
  await mathSeek(p,q,text,5);
  const eq=q('#paper math[display=block]'),slot=q('#paper math>mtable>mtr>mtd:last-child>mtext');
  const shape=()=>p.evaluate(async()=>{
    await document.fonts.ready;
    for(let i=0;i<4;i++)await new Promise(requestAnimationFrame);
    return ['textarea','math[display=block]','math>mtable>mtr>mtd:last-child>mtext','.mac-tex-open',
      'math>mtable>mtr>mtd:last-child','math>mtable>mtr>mtd.rm-display-body'].map(s=>{
      const {x,y,width,height}=paper.querySelector(s).getBoundingClientRect();
      return [x,y,width,height];
    });
  });
  assert.equal(await slot.count(),1);
  assert.equal(await slot.textContent(),'');
  assert.equal(await slot.getAttribute('aria-hidden'),'true');
  await eq.hover();
  const before=await shape();
  await p.evaluate(()=>releaseMath());
  await p.waitForFunction(()=>paper.querySelector('math[display=block]')?.textContent.endsWith('(3)'));
  const after=await shape();
  // WebKit is the Mac app's renderer. Chromium rounds the generated line
  // box and MathML glyph metrics separately. Require subpixel agreement
  // there and an unmoved input and edit button on both engines.
  assert.deepEqual(after[0],before[0]);assert.deepEqual(after[3],before[3]);
  if(browserType.name()==='webkit')assert.deepEqual(after,before);
  else after.forEach((row,i)=>row.forEach((v,j)=>{
    assert.ok(Math.abs(v-before[i][j])<.25,JSON.stringify({tex,i,j,before,after}));
  }));
  assert.equal(await slot.getAttribute('aria-hidden'),null);
  assert.ok(await p.evaluate(()=>active.field===initialField&&!dirty));
  await q('.mac-tex-open').click();
  assert.equal(await f.inputValue(),'$$\n'+tex+'\n$$');
},{width:780,height:620});
console.log('The tag gutter, hover button and cases stay fixed when a delayed Mac equation number arrives');
