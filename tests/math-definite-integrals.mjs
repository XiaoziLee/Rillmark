import {test} from './browser.mjs';
import {geckoInk} from './support/math-ink.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}",82.1007,14.15291,9.94456],
  ["\\int_{-\\infty}^{\\infty}",20.27783,14.15291,9.94456],
  ["\\int_{-\\infty}^{+\\infty}",24.61118,15.47237,9.94456],
  ["\\int_0^\\infty",18.47226,14.15291,9.11122],
  ["\\int_0^{+\\infty}",24.61118,15.47237,9.11122],
  ["\\int_a^b",14.01668,16.00012,9.11122],
  ["\\int_{-1}^{1}",16.29172,15.65013,9.94456],
  ["\\int_{0}^{1}",14.48615,15.65013,9.11122],
  ["\\int_{-\\pi}^{\\pi}",17.23306,14.15291,9.94456],
  ["\\int_{-\\infty}^{\\infty}f(x)\\,dx",53.99655,14.15291,9.94456],
  ["\\int_{-\\infty}^{\\infty}\\exp(-x^2)\\,dx",75.56604,14.15291,9.94456],
  ["\\int_{-\\infty}^{\\infty}e^{-ax^2}\\,dx",58.7127,14.15291,9.94456],
  ["\\int_{-\\infty}^{\\infty}e^{-x^2/2}\\,dx",62.45842,14.15291,9.94456],
  ["\\int_0^\\infty e^{-x}\\,dx",48.66666,14.15291,9.11122],
  ["\\int_0^\\infty e^{-x^2}\\,dx",52.56949,14.15291,9.11122],
  ["\\int_{-\\infty}^\\infty e^{-t^2}\\,\\mathrm{d}t",51.10773,14.15291,9.94456],
  ["\\int_{-\\infty}^\\infty e^{-x^2}\\,dx",54.37506,14.15291,9.94456],
  ["\\int_{-\\infty}^{0} e^{-x^2}\\,dx",54.37506,15.65013,9.94456],
  ["\\int_{0}^{1} x^2\\,dx",38.94093,15.65013,9.11122],
  ["\\int_0^1\\frac{1}{1+x}\\,dx",54.07695,15.65013,9.11122],
  ["\\int_{-\\infty}^{\\infty}e^{-i\\omega t}\\,dt",54.9724,14.15291,9.94456],
  ["\\int_0^{\\infty} \\sin x\\,dx",52.38535,14.15291,9.11122],
  ["\\int_0^\\infty \\frac{\\sin x}{x}\\,dx",54.78534,14.15291,9.11122],
  ["\\int^b_a f(x)\\,dx",47.7354,16.00012,9.11122],
  ["\\int_{-a}^a f(x)\\,dx",50.36195,14.15291,9.94456],
  ["\\int_{1}^{2}",14.48615,15.65013,9.11122],
  ["\\int_{-\\infty}^{\\infty} x\\,dx",40.24649,14.15291,9.94456],
  ["\\int_0^1 x\\,dx",34.4548,15.65013,9.11122],
  ["\\int_\\alpha^\\beta f(x)\\,dx",49.11287,16.00012,9.11122],
  ["\\int_{-\\infty}^\\infty e^{-x^2}\\mathrm{d}x=\\sqrt{\\pi}",80.78477,14.15291,9.94456],
];
const source=samples.map(([s])=>'$$'+s+'$$').join('\n\n');
await test(async (page,k,f,q)=>{
  await page.evaluate(text=>loadFile({name:'排版.md',text}),source);
  const measure=async target=>{
    for(const size of [16,24,36,48]){
      const ink=await geckoInk(target,size);
      const readings=await target.locator('math').evaluateAll(async(ms,{px,ink})=>{
        for(const m of ms){
          m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
          m.append(document.createElementNS(m.namespaceURI,'mspace'));
        }
        ms[0].getBoundingClientRect();
        await document.fonts.ready;
        const rect=e=>e.getBoundingClientRect();
        return ms.map((m,i)=>{
          const box=rect(m),y=rect(m.lastElementChild).top;
          m.lastElementChild.remove();
          const pt=v=>v/px*10;
          const width=pt(box.width);
          const above=ink[i]?.above??pt(y-box.top),below=ink[i]?.below??pt(box.bottom-y);
          const [base,lower,upper]=m.querySelector('msubsup').children;
          const x=e=>pt(rect(e).left-box.left);
          const exponential=m.querySelector('.rm-exponential');
          return {width,above,below,origin:x(base),lower:x(lower),upper:x(upper),
            factor:exponential&&x(exponential),advance:exponential&&pt(rect(exponential).width)};
        });
      },{px:size,ink});
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        assert.ok(Math.abs(row.width-w)<.62,message);
        assert.ok(Math.abs(row.above-h)<.4 && Math.abs(row.below-d)<.35,message);
        // The first stroke starts at 0, the lower script at 10mu and the upper at 1em.
        assert.ok(Math.abs(row.origin)<.02 && Math.abs(row.lower-100/18)<.04,message);
        assert.ok(Math.abs(row.upper-10)<.04,message);
        if(i===0){
          assert.ok(Math.abs(row.factor-21.9445)<.1,message);
          assert.ok(Math.abs(row.advance-19.844)<.14,message);
        }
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
console.log('TeX side limits, Gaussian factor position, nested script widths and export OK');
