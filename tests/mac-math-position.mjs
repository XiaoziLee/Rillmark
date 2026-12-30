import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mathSeek} from './helpers/mac-math-seek.mjs';

for(const formula of ['\\sq{(x-2)}+\\sq{(y-1)}=\\sq{r}','\\frac{\\sq{(x-2)}}{1+\\frac{a}{b}}']){
  await test(async(p,k,f,q)=>{
    const text='## The pond\n\nA small ripple.\n\n$$'+formula+'\\label{circle}$$\n\nSee $\\eqref{circle}$.\n\n'+
      '### Area\n\nAt constant radius.\n\n$$A=\\pi r^2\\tag{A}$$\n\n';
    await mathSeek(p,q,text,text.indexOf('x-2')+2);
    await q('.tex-wait').waitFor();
    await f.evaluate(el=>{const i=el.value.indexOf('x-2')+2;el.setSelectionRange(i,i+1,'backward')});
    const position=()=>p.evaluate(async()=>{
      await document.fonts.ready;
      for(let i=0;i<4;i++)await new Promise(requestAnimationFrame);
      const el=active.field;
      return [el===initialField,document.activeElement===el,el.getBoundingClientRect().top,
        el.value.slice(el.selectionStart,el.selectionEnd),el.selectionDirection,dirty];
    });
    const before=await position();
    assert.deepEqual(before,[true,true,before[2],'2','backward',false]);
    assert.ok(before[2]>=0&&before[2]<740);
    await p.evaluate(()=>releaseMath());
    await q('.equation-preview msup').first().waitFor();
    const after=await position();
    assert.ok(Math.abs(after[2]-before[2])<=1,JSON.stringify({before,after}));
    assert.deepEqual(after,[true,true,after[2],'2','backward',false]);
    await k.insertText('3');
    assert.equal(await p.evaluate(()=>state.text.endsWith(tail.replace('x-2','x-3'))),true);
    await k.press('Meta+z');await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  },{width:920,height:740});
}
console.log('Mac formula reflow preserves the focused line at the end of a long file for powers and stacked fractions');
