import {test} from './browser.mjs';
import {geckoInk} from './support/math-ink.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["\\sqrt[3]{x^3}",19.15988,10.03815,0.36182],
  ["\\sqrt{x^2}",18.53476,10.03815,0.36182],
  ["\\sqrt[3]{x^2}",19.15988,10.03815,0.36182],
  ["\\sqrt[5]{x^5}",19.15988,10.03815,0.36182],
  ["\\sqrt[n]{x^n}",21.11824,9.28954,1.11043],
  ["\\sqrt{x^3}",18.53476,10.03815,0.36182],
  ["\\sqrt{a^2}",18.10538,10.03815,0.36182],
  ["\\sqrt{z^2}",17.90979,10.03815,0.36182],
  ["\\sqrt[n]{a^2}",19.73166,10.03815,0.36182],
  ["\\sqrt[3]{z^3}",18.53491,10.03815,0.36182],
  ["\\sqrt{x^n}",19.49196,9.28954,1.11043],
  ["\\sqrt{x^m}",21.64474,9.28954,1.11043],
  ["\\sqrt[4]{x^4}",19.15988,10.03815,0.36182],
  ["\\sqrt{x^{10}}",22.52089,10.03815,0.36182],
  ["\\sqrt{x^2}+1",35.75691,10.03815,0.83333],
  ["\\sqrt[3]{x^3}=\\sqrt{x^2}",51.02786,10.03815,0.36182],
  ["\\sqrt[n]{z^n}",20.49327,9.28954,1.11043],
  ["\\sqrt{x^5}",18.53476,10.03815,0.36182],
  ["\\sqrt[3]{x^9}",19.15988,10.03815,0.36182],
  ["\\sqrt{a^3}",18.10538,10.03815,0.36182],
  ["\\sqrt[m]{x^m}",25.00717,9.28954,1.11043],
  ["\\sqrt{w^n}",21.20494,9.28954,1.11043],
  ["\\sqrt[2]{r^2}",18.23398,10.03815,0.36182],
  ["\\sqrt{c^2}",17.14705,10.03815,0.36182],
  ["\\sqrt[3]{s^2}",18.13211,10.03815,0.36182],
  ["\\sqrt{u^2}",18.54407,10.03815,0.36182],
  ["\\sqrt[4]{v^4}",18.65062,10.03815,0.36182],
  ["\\sqrt[5]{x^{12}}",23.14601,10.03815,0.36182],
  ["\\sqrt[n]{a^n}",20.68886,9.28954,1.11043],
  ["\\sqrt{r^n}",18.56606,9.28954,1.11043],
  ["\\sqrt{a^x}",18.65398,9.28954,1.11043],
  ["\\sqrt[4]{x^{16}}",23.14601,10.03815,0.36182],
  ["\\sqrt{x^2}+\\sqrt{a^2}",48.86227,10.03815,0.83333],
  ["\\sqrt[3]{x^3}+\\sqrt[3]{a^3}",50.11252,10.03815,0.83333],
  ["\\sqrt[4]{x^4}+\\sqrt[n]{a^n}",52.07088,10.03815,1.11043],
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
        return ms.map((m,i)=>{
          const box=rect(m),y=rect(m.lastElementChild).top;
          m.lastElementChild.remove();
          const pt=v=>v/px*10;
          const width=pt(box.width);
          // The radical's top includes the TeX clearance above the
          // rule. Its bottom in Gecko includes an unused text descent.
          const above=ink[i]?Math.max(ink[i].above,...[...m.querySelectorAll('mroot,msqrt')].map(r=>pt(y-rect(r).top))):pt(y-box.top);
          const below=ink[i]?.below??pt(box.bottom-y);
          const powers=[...m.querySelectorAll('.rm-short-power')];
          const degrees=[...m.querySelectorAll('mroot')].map(r=>{
            const degree=r.lastElementChild;
            const start=rect(r).left-parseFloat(getComputedStyle(r).marginLeft);
            return pt(rect(degree).left-start);
          });
          return {width,above,below,degrees,count:powers.length};
        });
      },{px:size,ink});
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        assert.equal(row.count,expr.match(/\\sqrt/g).length,message);
        assert.ok(Math.abs(row.width-w)<.35,message);
        assert.ok(Math.abs(row.above-h)<.38 && Math.abs(row.below-d)<.38,message);
        assert.ok(Math.abs(row.above+row.below-h-d)<.32,message);
        for(const x of row.degrees)assert.ok(Math.abs(x-50/18)<.03,message);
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
console.log('Short radicand powers, optical digit widths and TeX shoulder in live and exported HTML OK');
