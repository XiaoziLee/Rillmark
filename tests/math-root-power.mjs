import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["\\sqrt[n^2]{z}",18.95277,9.18913,1.90904],
  ["\\sqrt[n^2]{x}",19.57774,9.18913,1.90904],
  ["\\sqrt[n^2]{y}",19.12407,8.02245,2.88127],
  ["\\sqrt[n^2]{2}",18.86249,10.47247,0.8396],
  ["\\sqrt[n^3]{a}",19.14836,9.18913,1.90904],
  ["\\sqrt[k^2]{x}",19.04532,9.18913,1.90904],
  ["\\sqrt[2^n]{x}",19.57774,8.49092,1.90904],
  ["\\sqrt[n^m]{x}",22.31505,8.49092,1.90904],
  ["\\sqrt[n^k]{x}",20.04648,9.43913,1.90904],
  ["\\sqrt[12]{z}",17.45161,8.49092,1.90904],
  ["\\sqrt[25]{x}",18.07658,8.49092,1.90904],
  ["\\sqrt[n^2]{1}",18.86249,10.47247,0.8396],
  ["\\sqrt[3^2]{x}",18.57658,9.18913,1.90904],
  ["\\sqrt[n^2]{b}",18.15413,10.77248,0.5896],
  ["\\sqrt[n^2]{A}",21.36249,10.70581,0.64516],
  ["\\sqrt[2^k]{y}",18.59164,8.27245,2.88127],
  ["\\sqrt[m^n]{a}",21.88567,8.49092,1.90904],
  ["\\sqrt[x^2]{x}",19.13211,9.18913,1.90904],
  ["\\sqrt[3^4]{2}",17.86133,10.47247,0.8396],
  ["\\sqrt[n^4]{x}",19.57774,9.18913,1.90904],
  ["\\sqrt[4^2]{k}",18.38216,10.77248,0.5896],
  ["\\sqrt[i^2]{x}",17.8416,9.18913,1.90904],
  ["\\sqrt[100]{z}",20.85445,8.49092,1.90904],
  ["\\sqrt[1024]{x}",24.88225,8.49092,1.90904],
  ["\\sqrt[20]{y}",17.62291,7.51869,2.88127],
  ["\\sqrt[12]{19}",22.36134,9.56036,0.8396],
  ["\\sqrt[25]{b}",16.65297,9.81036,0.5896],
  ["\\sqrt[12]{\\alpha}",18.79535,8.49092,1.90904],
  ["\\sqrt[2^n]{\\pi}",19.92152,8.49092,1.90904],
  ["\\sqrt[a^2]{x}",19.0459,9.18913,1.90904],
  ["\\sqrt[r^2]{x}",18.70389,9.18913,1.90904],
  ["\\sqrt[h^2]{x}",19.31154,9.18913,1.90904],
  ["\\sqrt[t^2]{x}",17.99207,9.18913,1.90904],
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
          const r=m.querySelector('mroot'),body=rect(r.firstElementChild);
          const label=r.lastElementChild,degree=rect(label);
          const script=label.tagName==='msup'?label.lastElementChild:null;
          return {width,above,below,left:pt(degree.left-box.left),gap:pt(body.left-degree.right),
            end:pt(box.right-body.right),script:script?pt(parseFloat(getComputedStyle(script).fontSize)):null};
        });
      },size);
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        assert.ok(Math.abs(row.width-w)<.45,message);
        assert.ok(Math.abs(row.above-h)<.45&&Math.abs(row.below-d)<.24,message);
        assert.ok(Math.abs(row.end)<.03&&row.gap>2.65&&Math.abs(row.left-50/18)<.025,message);
        if(expr.includes('^'))assert.ok(Math.abs(row.script-5)<.02,message);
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
console.log('TeX scriptscript size and 5mu shoulder for power and decimal indices on 33 simple roots');
