import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const simple=[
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
];
const compound=[
  ["\\sum_{i=1}^{10}",14.44447,18.01115,12.79865],
  ["\\sum_{k=1}^{100}",14.54521,18.01115,13.02782],
  ["\\sum_{k=10}^{n}",18.53134,16.51393,13.02782],
  ["\\sum_{i=10}^{100}",16.94046,18.01115,12.79865],
  ["\\sum_{k=0}^{n-1}",15.17947,18.01115,13.02782],
  ["\\prod_{i=1}^{n+1}",15.06837,18.01115,12.79865],
  ["\\sum_{j=0}^{2n-1}",19.1656,18.01115,14.15974],
  ["\\prod_{k=10}^{N+1}",18.53134,18.28339,13.02782],
  ["\\sum_{i=1}^{n-j}",14.9069,18.6042,12.79865],
  ["\\sum_{i=-1}^{n}",19.20435,16.51393,13.63199],
  ["\\prod_{i=0}^{2n}",12.95433,18.01115,12.79865],
  ["\\sum_{k=10}^{1000}",18.53134,18.01115,13.02782],
  ["\\sum_{i=1}^{n-1} x_i",25.89066,18.01115,12.79865],
  ["\\prod_{i=1}^{10}",12.95433,18.01115,12.79865],
  ["\\sum_{k=1}^{10}",14.54521,18.01115,13.02782],
  ["\\sum_{i=1}^{5}",14.44447,18.01115,12.79865],
  ["\\sum_{i=1}^{n+100}",23.04063,18.01115,12.79865],
  ["2\\sum_{i=1}^{10}",21.11111,18.01115,12.79865],
  ["\\sum_{i=1}^n\\prod_{k=1}^{10}",30.65631,18.01115,13.02782],
  ["2\\sum_{i=1}^{10} x_i",31.8223,18.01115,12.79865],
  ["\\sum_{i=10}^{100} x_i+\\prod_{j=-2}^{n-1}+\\sum_{k=1}^{n-j}",85.98036,18.6042,14.15974],
];
const single=[
  ["\\sum_{i=1}",14.44447,10.50006,12.79865],
  ["\\sum_{k=0}",14.54521,10.50006,13.02782],
  ["\\sum^n",14.44447,16.51393,5.50006],
  ["\\sum^{n-1}",15.17947,18.01115,5.50006],
  ["\\prod_{j=10}",17.82474,10.50006,14.15974],
  ["\\sum_{i=-1}",19.20435,10.50006,13.63199],
  ["\\sum^{100}",14.44447,18.01115,5.50006],
  ["\\prod^{n-j}",14.9069,18.6042,5.50006],
  ["\\sum_{k=10} x_k",30.8334,10.50006,13.02782],
  ["\\prod^{N+1} x",24.59167,18.28339,5.50006],
];
const native=[
  ["\\bigcup_{i=1}^n A_i",25.45026,16.51393,12.79865],
  ["\\sum_{\\ell=1}^n x^\\ell",25.67363,16.51393,13.02782],
  ["\\sum_{a=1}^{b}a",21.4152,18.36115,12.67783],
  ["\\sum_{m=1}^{p}m",27.66792,16.98616,12.67783],
  ["\\sum_{p=1}^{r}p",21.14235,16.51393,14.03893],
];
const samples=[...simple,...compound,...single,...native];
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
          const series=m.querySelectorAll('munder.rm-series,mover.rm-series,munderover.rm-series');
          if(!series.length)return {native:true};
          const pos=s=>{
            const marker=document.createElementNS(m.namespaceURI,'mspace');
            s.append(marker);const offset=pt(rect(marker).top-y);marker.remove();
            return offset;
          };
          const center=e=>rect(e).left+rect(e).width/2;
          const limits=Array.from(series,node=>{
            const [operator,...scripts]=node.children;
            const lower=node.localName==='mover'?null:pos(scripts[0]);
            const upper=node.localName==='munder'?null:pos(scripts.at(-1));
            const alignment=Math.max(...scripts.map(el=>pt(Math.abs(center(el)-center(operator)))));
            return {alignment,lower,upper};
          });
          return {width,above,below,limits};
        });
      },size);
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        if(i>=samples.length-native.length)return assert.equal(row.native,true,message);
        // Read off the glyph origins in the dvisvgm output. A descending
        // j has the same baseline as i, but the extra depth is visible.
        const terms=expr.split(/\\(?:sum|prod)/).slice(1);
        assert.equal(row.limits.length,terms.length,message);
        for(const [j,term] of terms.entries()){
          const index=term.match(/\{([a-z])=/)?.[1];
          const expected=/[kl]/.test(index)?12.02782:/[ij]/.test(index)?11.79865:11.67783;
          // A descending j above the sign clears it by a further .472pt.
          const rise=term.includes('^{n-j}')?12.9722:12.5;
          const {lower,upper,alignment}=row.limits[j];
          if(index)assert.ok(Math.abs(lower-expected)<.07,message);
          else assert.equal(lower,null,message);
          if(term.includes('^'))assert.ok(Math.abs(upper+rise)<.07,message);
          else assert.equal(upper,null,message);
          assert.ok(alignment<.035,message);
        }
        if(i===1||i>=simple.length)assert.ok(Math.abs(row.width-w)<.07,message);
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
