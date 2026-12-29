import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["\\sum_{k=1}^{n} k^2=\\frac{n(n+1)(2n+1)}{6}",114.959,16.51393,13.02782],
  ["\\sum_{k=1}^{n}",14.54521,16.51393,13.02782],
  ["\\sum_{k=1}^{n} k^2",26.21881,16.51393,13.02782],
  ["\\sum_{k=1}^{n} k",21.73268,16.51393,13.02782],
  ["\\sum_{i=0}^{n} i",19.55623,16.51393,12.79865],
  ["\\sum_{j=1}^{n}a_j",25.61055,16.51393,14.15974],
  ["\\sum_{r=1}^{m}r^2",25.3866,16.51393,12.67783],
  ["\\sum_{t=1}^{n}t",19.72221,16.51393,12.67783],
  ["\\sum_{k=0}^{m}x^k",26.84727,16.51393,13.02782],
  ["\\sum_{k=1}^{N}k^2",26.21881,18.28339,13.02782],
  ["\\sum_{i=1}^{\\infty}\\frac{1}{i^2}",26.44235,16.51393,12.79865],
  ["\\sum_{i=1}^{n} a_i",24.72627,16.51393,12.79865],
  ["\\prod_{i=1}^{n} i",18.06609,16.51393,12.79865],
  ["\\prod_{k=0}^{n} k",21.73268,16.51393,13.02782],
  ["\\sum_{x=1}^{n}x^2",26.5278,16.51393,12.67783],
  ["\\sum_{i=1}",14.44447,10.50006,12.79865],
  ["\\sum_{k=0}",14.54521,10.50006,13.02782],
  ["\\sum^n",14.44447,16.51393,5.50006],
  ["\\sum_{i=1}^{n-1} x_i",25.89066,18.01115,12.79865],
  ["\\sum_{k=1}^{10}",14.54521,18.01115,13.02782],
  ["\\bigcup_{i=1}^n A_i",25.45026,16.51393,12.79865],
  ["\\sum_{\\ell=1}^n x^\\ell",25.67363,16.51393,13.02782],
  ["\\sum_{a=1}^{b}a",21.4152,18.36115,12.67783],
  ["\\sum_{m=1}^{p}m",27.66792,16.98616,12.67783],
  ["\\sum_{p=1}^{r}p",21.14235,16.51393,14.03893],
];
const source=samples.map(([s])=>'$$'+s+'$$').join('\n\n');
await test(async (page,k,f,q)=>{
  await page.evaluate(text=>loadFile({name:'排版.md',text}),source);
  const measure=async target=>{
    for(const size of [16,24,36,48]){
      const readings=await target.locator('math').evaluateAll(async(ms,px)=>{
        for(const m of ms){
          m.parentElement.style.whiteSpace='nowrap';
          m.parentElement.style.minWidth='max-content';
          m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
          m.append(document.createElementNS(m.namespaceURI,'mspace'));
        }
        ms[0].getBoundingClientRect();
        await document.fonts.ready;
        const rect=e=>e.getBoundingClientRect();
        return ms.map(m=>{
          const box=rect(m),y=rect(m.lastElementChild).top;
          m.lastElementChild.remove();
          const pt=v=>v/px*10;
          const width=pt(box.width),above=pt(y-box.top),below=pt(box.bottom-y);
          const series=m.querySelector('munderover.rm-series');
          if(!series)return {native:true};
          const [operator,lower,upper]=series.children;
          const pos=s=>{
            const marker=document.createElementNS(m.namespaceURI,'mspace');
            s.append(marker);const offset=pt(rect(marker).top-y);marker.remove();
            return offset;
          };
          const center=e=>rect(e).left+rect(e).width/2;
          const alignment=Math.max(...[lower,upper].map(el=>pt(Math.abs(center(el)-center(operator)))));
          return {width,above,below,alignment,lower:pos(lower),upper:pos(upper)};
        });
      },size);
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        if(i>=15)return assert.equal(row.native,true,message);
        // Read off the glyph origins in the dvisvgm output. A descending
        // j has the same baseline as i, but the extra depth is visible.
        const expected=/[kl]=/.test(expr) ? 12.02782 : /[ij]=/.test(expr) ? 11.79865 : 11.67783;
        assert.ok(Math.abs(row.lower-expected)<.07&&Math.abs(row.upper+12.5)<.07,message);
        assert.ok(row.alignment<.035,message);
        if(i===1)assert.ok(Math.abs(row.width-w)<.07,message);
        // A fraction or a following superscript may affect total width.
        // In these samples both vertical extremes belong to the limits.
        if(process.env.RILLMARK_ENGINE!=='firefox')assert.ok(Math.abs(row.above-h)<.08&&Math.abs(row.below-d)<.08,message);
      });
    }
  };
  await measure(q('#paper'));
  const download=page.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await download).path(),'utf8');
  const copy=await page.context().browser().newPage();
  try{await copy.setContent(html);await measure(copy);}finally{await copy.close();}
  assert.equal(await page.evaluate(()=>state.text),source);
});
console.log('Display sums and products use aligned TeX upper and lower baselines in preview and HTML');
