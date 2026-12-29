import {test} from './browser.mjs';
import assert from 'node:assert/strict';

// The MathML boxes alone cannot tell us whether Gecko or the CSS painter
// actually drew the operator. Toggle just its ink, preserving every advance.
await test(async(p,k,f,q)=>{
  const cases=['\\widetilde{x}','\\widetilde{ABC}','\\widetilde{a+b+c}','\\utilde{x+y+z}',
    '\\widecheck{ABC}','\\overbrace{a+b+c}^{n=3}','\\underbrace{a+b+c}_{k=3}'];
  const text=cases.map(s=>'$$'+s+'$$').join('\n\n');
  await p.evaluate(text=>loadFile({name:'strokes.md',text}),text);
  const paper=q('#paper');
  await paper.locator('math').evaluateAll(async ms=>{
    for(const m of ms)m.style.cssText='font-size:28px;margin:.35em 0';
    ms[0].getBoundingClientRect();await document.fonts.ready;
  });
  const capture=async()=>(await paper.screenshot({animations:'disabled'})).toString('base64');
  const normal=await capture();
  const count=await paper.locator('.rm-wide,.rm-brace').evaluateAll(marks=>{
    for(const m of marks)m.style.visibility='hidden';
    return marks.length;
  });
  assert.equal(count,cases.length);
  const deltas=await paper.evaluate(async(node,pngs)=>{
    const [a,b]=await Promise.all(pngs.map(async s=>{
      const i=new Image();i.src='data:image/png;base64,'+s;await i.decode();
      const c=document.createElement('canvas');c.width=i.width;c.height=i.height;
      const ctx=c.getContext('2d');ctx.drawImage(i,0,0);
      return ctx.getImageData(0,0,c.width,c.height);
    }));
    if(a.width!==b.width||a.height!==b.height)throw Error('Operator visibility changed layout');
    const base=node.getBoundingClientRect();
    return [...node.querySelectorAll('math')].map(m=>{
      const r=m.getBoundingClientRect();
      let ink=0;
      for(let y=Math.ceil(r.top-base.top);y<r.bottom-base.top;y++){
        for(let x=0;x<a.width;x++){
          const i=4*(y*a.width+x);
          if(Math.abs(a.data[i]-b.data[i])>32)ink++;
        }
      }
      return ink;
    });
  },[normal,await capture()]);
  assert.equal(deltas.length,cases.length);
  deltas.forEach((pixels,i)=>assert.ok(pixels>8,JSON.stringify({expr:cases[i],pixels})));
  assert.equal(await p.evaluate(()=>state.text),text);
});
console.log('Upper and lower wave, caron and brace ink verified by pixel differences');
