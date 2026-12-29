import {test} from './browser.mjs';
import {geckoInk} from './support/math-ink.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["x_{1,2}=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}",100.53409,15.89836,6.85951],
  ["\\frac{-b+\\sqrt{b^2-4ac}}{2a}",70.63834,15.89836,6.85951],
  ["\\frac{-b-\\sqrt{b^2-4ac}}{2a}",70.63834,15.89836,6.85951],
  ["\\frac{b+\\sqrt{b^2-4ac}}{2a}",62.86053,15.89836,6.85951],
  ["\\frac{\\sqrt{b^2-4ac}}{2a}",46.34674,15.89836,6.85951],
  ["\\frac{1}{\\sqrt{b^2-4ac}}",46.34674,13.20952,9.2999],
  ["\\frac{-b\\pm\\sqrt{b^2-4a c}}{2a}",70.63834,15.89836,6.85951],
  ["\\frac{-b\\pm\\sqrt{b^2-4}}2",61.02489,15.89836,6.85951],
  ["\\frac{-d\\pm\\sqrt{d^2-4ac}}{2a}",72.46475,15.89836,6.85951],
  ["\\frac{-h\\pm\\sqrt{h^2+4ab}}{2}",73.54228,15.89836,6.85951],
  ["x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}",89.68683,15.89836,6.85951],
  ["x=\\dfrac{-b\\pm\\sqrt{b^2-4ac}}{2a}",89.68683,15.89836,6.85951],
  ["\\frac{\\sqrt{b^2+4}}{2}",36.73329,15.89836,6.85951],
  ["\\frac{\\sqrt{b^2-1}}{2}",36.73329,15.89836,6.85951],
  ["\\frac{\\sqrt{b^2+1}-b}{2}",53.24709,15.89836,6.85951],
  ["\\frac{b+\\sqrt{b^2-ac}}{a}",57.86052,15.89836,6.85951],
];
const source=samples.map(([s])=>'$$'+s+'$$').join('\n\n');
await test(async (page,k,f,q)=>{
  await page.evaluate(text=>loadFile({name:'排版.md',text}),source);
  const measure=async target=>{
    for(const size of [16,18,24,36,48]){
      const ink=await geckoInk(target,size);
      const readings=await target.locator('math').evaluateAll(async(ms,{px,ink})=>{
        for(const m of ms){
          m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
          m.append(document.createElementNS(m.namespaceURI,'mspace'));
        }
        ms[0].getBoundingClientRect();
        await document.fonts.ready;
        const rect=e=>e.getBoundingClientRect();
        // Remove the line descent at each actual font size before
        // comparing a full-size variable with its smaller exponent.
        const baseline=e=>{
          const math=document.createElementNS(e.namespaceURI,'math');
          const marker=document.createElementNS(e.namespaceURI,'mspace');
          const token=e.cloneNode(true);
          math.style.cssText='position:absolute;left:0;top:0;visibility:hidden';
          math.style.fontSize=getComputedStyle(e).fontSize;
          math.append(token,marker);document.body.append(math);
          const descent=rect(token).bottom-rect(marker).top;
          math.remove();
          return rect(e).bottom-descent;
        };
        return ms.map((m,i)=>{
          const box=rect(m),y=rect(m.lastElementChild).top;
          m.lastElementChild.remove();
          const pt=v=>v/px*10;
          // A following token adds thin space after a fraction. Measure
          // the original advance after removing the baseline marker.
          const width=pt(rect(m).width);
          const root=m.querySelector('.rm-cramped-root');
          const above=ink[i]?Math.max(ink[i].above,pt(y-rect(root).top)):pt(y-box.top);
          const below=ink[i]?.below??pt(box.bottom-y);
          const base=root.querySelector('msup > mi'),power=base.nextElementSibling;
          const offset=ink[i]?pt(baseline(base)-baseline(power)):pt(rect(base).bottom-rect(power).bottom);
          return {width,above,below,offset,shoulder:pt(rect(base).left-rect(root).left)};
        });
      },{px:size,ink});
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        assert.ok(Math.abs(row.width-w)<.25,message);
        assert.ok(Math.abs(row.above-h)<.35 && Math.abs(row.below-d)<.31,message);
        assert.ok(Math.abs(row.above+row.below-h-d)<.39,message);
        assert.ok(Math.abs(row.offset-2.889)<.35,message);
        assert.ok(Math.abs(row.shoulder-25/3)<.05,message);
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
console.log('TeX quadratic roots use a cramped exponent and matching radical in numerators, denominators and export');
