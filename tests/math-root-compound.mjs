import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["\\sqrt[n+1]{x+y}",41.70045,8.2826,2.11737],
  ["\\sqrt[n-1]{x+y}",41.97821,8.2826,2.11737],
  ["\\sqrt[n+1]{x}",24.21672,8.49092,1.90904],
  ["\\sqrt[n-1]{x}",24.49448,8.49092,1.90904],
  ["\\sqrt[n+1]{y}",23.76305,7.51869,2.88127],
  ["\\sqrt[n+2]{z}",23.59175,8.49092,1.90904],
  ["\\sqrt[n+1]{2}",23.50146,9.56036,0.8396],
  ["\\sqrt[n-1]{a+b}",40.57889,9.3937,1.00626],
  ["\\sqrt[2n+1]{x}",27.61955,8.49092,1.90904],
  ["\\sqrt[2n-1]{x+y}",45.38104,8.2826,2.11737],
  ["\\sqrt[2n]{x}",19.07774,8.49092,1.90904],
  ["\\sqrt[2n]{x+1}",36.2999,9.1437,1.25626],
  ["\\sqrt[2n+1]{a+b}",43.70396,9.3937,1.00626],
  ["\\sqrt[m+n]{x}",26.95403,8.49092,1.90904],
  ["\\sqrt[m-n]{x+y}",44.71552,8.2826,2.11737],
  ["\\sqrt[n+k]{a}",24.25607,8.49092,1.90904],
  ["\\sqrt[k+1]{b}",22.26068,9.81036,0.5896],
  ["\\sqrt[n+1]{x-1}",41.43887,9.1437,1.25626],
  ["\\sqrt[3]{x+y}",32.15749,8.2826,2.11737],
  ["\\sqrt[3]{a+b}",30.75816,9.3937,1.00626],
  ["\\sqrt[n]{x+y}",33.15865,8.2826,2.11737],
  ["\\sqrt{a+b}",30.13304,9.3937,1.00626],
  ["\\sqrt{x+y}",31.53236,8.2826,2.11737],
  ["\\sqrt{x-1}",31.27078,9.1437,1.25626],
  ["\\sqrt[3]{x+1}",31.8959,9.1437,1.25626],
  ["\\sqrt[3]{a+b}+\\sqrt[5]{\\frac{1}{2}}",61.00545,16.51328,7.88693],
  ["\\sqrt[n+10]{x}",27.61955,8.49092,1.90904],
  ["\\sqrt[2k]{x+1}",35.76747,9.1437,1.25626],
  ["\\sqrt[2k+1]{x+1}",44.30928,9.1437,1.25626],
  ["\\sqrt[n+m]{k}",26.7596,9.81036,0.5896],
  ["\\sqrt[m+n]{a+b}",43.03844,9.3937,1.00626],
  ["\\sqrt[2n]{2}",18.36249,9.56036,0.8396],
  ["\\sqrt[n+1]{x-y}",41.70045,8.2826,2.11737],
];
const source=samples.map(([s])=>'$$'+s+'$$').join('\n\n');
await test(async (page,k,f,q)=>{
  await page.evaluate(text=>loadFile({name:'排版.md',text}),source);
  const measure=async target=>{
    for(const size of [16,18,24,36,48]){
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
          const degree=m.querySelector('mroot > .rm-index-expression + mrow');
          const inset=degree?pt(rect(degree).left-box.left):null;
          return {width,above,below,inset};
        });
      },size);
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        assert.ok(Math.abs(row.width-w)<.34,message);
        assert.ok(Math.abs(row.above-h)<.55 && Math.abs(row.below-d)<.55,message);
        assert.ok(Math.abs(row.above+row.below-h-d)<.12,message);
        if(expr.startsWith('\\sqrt[')&&expr.indexOf(']')>7){
          assert.notEqual(row.inset,null,message);
          assert.ok(Math.abs(row.inset-50/18)<.04,message);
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
console.log('Compound TeX degrees, optical advance, short radicands and HTML export OK');
