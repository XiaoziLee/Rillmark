import {test} from './browser.mjs';
import assert from 'node:assert/strict';

// TeX Live 2026, amsmath 10pt. In addition to the TeX boxes, dvisvgm
// reports two 1.1955bp rules per brace and a 5.46bp rise from tip to tip.
const rows=[
  ['\\overbrace{a}^{n=3}',18.00018,19.0166,0],
  ['\\overbrace{xy}^{n=3}',18.00018,19.0166,1.94444],
  ['\\overbrace{a+b+c}^{n=3}',38.34938,21.6555,.83333],
  ['\\underbrace{d+e+f}_{k=3}',40.27766,6.94444,16.67216],
  ['\\overbrace{a+b+c}',38.34938,14.14441,.83333],
  ['\\underbrace{a+b+c}',38.34938,6.94444,8.0333],
  ['\\overbrace{a+b+c}^{n=3}=\\underbrace{a+b+c}_{k=3}',90.03198,21.6555,15.56105],
  ['\\overbrace{x+y+z+w+u+v}^{n=3}=\\underbrace{x+y+z+w+u+v}_{k=3}',204.40662,20.54439,16.67216],
  ['\\overbrace{\\frac{x}{y}}^{n=3}',18.00018,25.78168,8.80396]
];
await test(async(p,k,f,q)=>{
  const source=rows.map(([tex])=>'$$'+tex+'$$').join('\n\n');
  await p.evaluate(text=>loadFile({name:'braces.md',text}),source);
  const metrics=await q('#paper math').evaluateAll(async maths=>{
    for(const m of maths)m.style.cssText='display:inline;display:inline math;font-size:24px;padding:0;overflow:visible';
    maths[0].getBoundingClientRect();await document.fonts.ready;
    return maths.map(m=>{
      const box=m.getBoundingClientRect();return [box.width/2.4,box.height/2.4];
    });
  });
  assert.equal(metrics.length,rows.length);
  for(const [i,[tex,width,h,d]] of rows.entries()){
    const [w,height]=metrics[i];
    assert.ok(Math.abs(w/width-1)<.045&&Math.abs(height/(h+d)-1)<.075,
      JSON.stringify({tex,width,h,d,w,height}));
  }

  // At 100px, the projected stroke should be 12px and the full ink height
  // about 55px. Check pixels rather than trusting an unclipped layout box.
  await p.emulateMedia({colorScheme:'light'});
  for(const index of [2,3]){
    const math=q('#paper math').nth(index);
    await math.evaluate(m=>{m.style.fontSize='100px';m.style.color='#000'});
    const buffer=await math.locator('.rm-brace > mtext').screenshot();
    const ink=await p.evaluate(async png=>{
      const img=new Image();img.src='data:image/png;base64,'+png;await img.decode();
      const c=document.createElement('canvas');
      c.width=img.naturalWidth;c.height=img.naturalHeight;
      const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
      const {data}=ctx.getImageData(0,0,c.width,c.height);
      const bars=[0,0];let top=c.height,bottom=0,center=0;
      for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
        const amount=1-data[4*(y*c.width+x)]/255;
        if(amount>.25){
          top=Math.min(y,top);bottom=Math.max(y,bottom);
          if(x===Math.floor(c.width/2))center=y;
        }
        if(x===Math.floor(c.width/4))bars[0]+=amount;
        if(x===Math.floor(c.width*3/4))bars[1]+=amount;
      }
      return {bars,top,bottom,center,height:bottom-top+1};
    },buffer.toString('base64'));
    assert.ok(ink.bars.every(w=>Math.abs(w-12)<1)&&Math.abs(ink.height-55)<=2,JSON.stringify(ink));
    assert.ok(index===2?ink.center<ink.top+8:ink.center>ink.bottom-8,JSON.stringify(ink));
  }
  // Simulate an engine with :has but no CSS shape() support.
  await p.evaluate(()=>{
    const style=document.getElementById('math-typesetting');
    style.textContent=style.textContent.replace('@supports not (clip-path:shape','@supports (clip-path:shape');
  });
  const fallback=await q('#paper .rm-brace > mtext').evaluateAll(strokes=>strokes.every(s=>{
    const mark=s.getBoundingClientRect();
    const body=s.parentElement.previousElementSibling.getBoundingClientRect();
    return getComputedStyle(s).clipPath.startsWith('polygon(')&&mark.width>=body.width-1;
  }));
  assert.ok(fallback);
  assert.equal(await p.evaluate(()=>state.text),source);
});
console.log('Horizontal TeX brace curves, 1.8em minimum, painted rule thickness, rise and direction OK');
