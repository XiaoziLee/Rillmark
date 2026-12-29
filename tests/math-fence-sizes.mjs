import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["\\left\\langle\\frac ab,y\\right\\rangle",29.61412,11.50008,6.85951],
  ["\\left\\langle\\frac xy,y\\right\\rangle",32.8213,14.5001,9.50012],
  ["\\left\\langle\\frac 12,y\\right\\rangle",32.10605,14.5001,9.50012],
  ["\\left\\langle\\frac bn,y\\right\\rangle",33.10838,14.5001,9.50012],
  ["\\left\\langle\\frac ac,y\\right\\rangle",29.61412,11.50008,6.85951],
  ["\\left\\langle\\frac ga,y\\right\\rangle",29.61412,11.50008,6.85951],
  ["\\left\\langle\\frac x2,y\\right\\rangle",30.0435,11.50008,6.85951],
  ["\\left\\langle\\frac 3x,y\\right\\rangle",32.8213,14.5001,9.50012],
  ["\\left|\\frac ab\\right|",14.35254,11.50009,6.85951],
  ["\\left|\\frac xy\\right|",14.78192,14.50012,9.50012],
  ["\\left|\\frac 12\\right|",14.06667,14.50012,9.50012],
  ["\\left|\\frac bn\\right|",15.069,14.50012,9.50012],
  ["\\left|\\frac ac\\right|",14.35254,11.50009,6.85951],
  ["\\left|\\frac ga\\right|",14.35254,11.50009,6.85951],
  ["\\left|\\frac x2\\right|",14.78192,11.50009,6.85951],
  ["\\left|\\frac 3x\\right|",14.78192,14.50012,9.50012],
  ["\\left\\langle\\int f(x)\\,dx,y\\right\\rangle",68.42477,14.5001,9.50012],
  ["\\left\\langle\\int x\\,dx,y\\right\\rangle",54.67471,14.5001,9.50012],
  ["\\left|\\int f(x)\\,dx\\right|",50.38539,14.50012,9.50012],
];
const source=samples.map(([s])=>'$$'+s+'$$').join('\n\n');
await test(async (page,k,f,q)=>{
  await page.evaluate(text=>loadFile({name:'排版.md',text}),source);
  const measure=async target=>{
    for(const size of [16,24,36,48]){
      const readings=await target.locator('math').evaluateAll(async(ms,px)=>{
        for(const m of ms){
          m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
          m.append(document.createElementNS(m.namespaceURI,'mspace'));
        }
        ms[0].getBoundingClientRect();
        await document.fonts.ready;
        const rect=e=>e.getBoundingClientRect();
        return ms.map(m=>{
          const box=rect(m);
          m.lastElementChild.remove();
          const pt=v=>v/px*10;
          const width=pt(box.width);
          const signs=[...m.querySelectorAll('mo.rm-inner,mo.rm-absolute')];
          const heights=signs.map(e=>pt(rect(e).height));
          return {width,heights};
        });
      },size);
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        assert.equal(row.heights.length,2,message);
        const expected=h<13?18:24;
        assert.ok(row.heights.every(height=>Math.abs(height-expected)<.28),message);
        assert.ok(Math.abs(row.width-w)<(expr.includes('\\int')?1.6:.48),message);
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
console.log('TeX optical heights and side space for fractions and integrals between angle brackets or bars');
