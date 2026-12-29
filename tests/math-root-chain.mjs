import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["\\sqrt{\\frac{H}{p}}",21.52498,18.73552,11.66475],
  ["\\sqrt{\\frac{C}{q}}",20.2625,18.73552,11.66475],
  ["\\sqrt{\\frac{L}{g}}",19.20558,18.73552,11.66475],
  ["\\sqrt{\\frac{l}{g}}",17.52847,18.79108,11.60919],
  ["\\sqrt{\\frac{h}{g}}",18.16159,18.79108,11.60919],
  ["\\sqrt{\\frac{A}{y}}",19.90002,18.73552,11.66475],
  ["\\sqrt{\\frac{b}{p}}",17.43126,18.79108,11.60919],
  ["\\sqrt{\\frac{2h}{g}}",23.1616,18.79108,11.60919],
  ["\\sqrt{\\frac{2L}{g}}",24.2056,18.73552,11.66475],
  ["\\sqrt[3]{1+\\sqrt[4]{\\frac{x}{y}}}",46.58769,18.6098,11.79047],
  ["\\sqrt[4]{\\frac{x}{y}}",18.7404,14.4716,9.9286],
  ["\\sqrt[3]{\\frac{a}{b}}",18.31102,15.44382,8.95639],
  ["\\sqrt{\\frac{1}{2}}",17.40002,16.51328,7.88693],
  ["\\sqrt{\\frac{x}{z}}",18.11528,15.44382,8.95639],
  ["\\sqrt{\\frac{y}{x}}",18.11528,15.44382,8.95639],
  ["\\sqrt{\\frac{b}{a}}",17.6859,16.76328,7.63693],
  ["\\sqrt{\\frac{x}{1}}",18.11528,15.44382,8.95639],
  ["\\sqrt{\\frac{1}{x}}",18.11528,16.51328,7.88693],
  ["\\sqrt{1+\\sqrt{\\frac{1}{2}}}",44.6222,20.65147,9.7488],
  ["\\sqrt{\\sqrt{\\frac{x}{y}}}",28.1153,18.6098,11.79047],
  ["\\sqrt{\\sqrt{x}}",24.04865,13.62918,4.77097],
  ["\\sqrt{\\sqrt{y}}",23.59497,12.65695,5.7432],
  ["\\sqrt{1+\\sqrt{2}}",40.55554,14.69862,3.70152],
  ["\\sqrt{1+\\sqrt{1+\\sqrt{x}}}",68.49297,17.76738,6.63283],
  ["\\sqrt[n]{\\frac{x}{y}}",19.74156,14.4716,9.9286],
  ["\\sqrt[5]{1+\\sqrt[3]{\\frac{a}{b}}}",46.15831,19.58202,10.81825],
  ["\\sqrt{1+\\sqrt{x}}",41.2708,13.62918,4.77097],
  ["\\sqrt{1+\\sqrt{y}}",40.81712,12.65695,5.7432],
  ["\\sqrt{1+\\sqrt{a}}",40.84142,13.62918,4.77097],
  ["\\sqrt{1+\\sqrt{b}}",39.84718,14.82675,3.5734],
  ["\\sqrt{1+\\sqrt{1}}",40.55554,14.69862,3.70152],
  ["\\sqrt{\\sqrt{a}}",23.61926,13.62918,4.77097],
  ["\\sqrt{\\sqrt{b}}",22.62503,14.94862,3.45152],
  ["\\sqrt{\\sqrt{1}}",23.33339,14.69862,3.70152],
  ["\\sqrt[3]{\\sqrt[4]{x}}",25.29889,13.62918,4.77097],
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
          const box=rect(m),y=rect(m.lastElementChild).top;
          m.lastElementChild.remove();
          const pt=v=>v/px*10;
          const width=pt(box.width),above=pt(y-box.top),below=pt(box.bottom-y);
          const roots=[...m.querySelectorAll('.rm-tall-root')].map(r=>{
            const gap=pt(rect(r).right-rect(r.firstElementChild).right);
            const index=r.querySelector(':scope > .rm-degree');
            return {gap,room:index?pt(rect(r.firstElementChild).left-rect(index).right):null};
          });
          return {width,above,below,roots};
        });
      },size);
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        assert.ok(Math.abs(row.width-w)<.43,message);
        assert.ok(Math.abs(row.above-h)<.24&&Math.abs(row.below-d)<.24,message);
        assert.ok(row.roots.length&&row.roots.every(r=>Math.abs(r.gap)<.04&&(r.room===null||r.room>1)),message);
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
console.log('TeX width, baseline and degree clearance of 35 nested and fractional radicals in live and exported HTML');
