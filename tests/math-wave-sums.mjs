import {waveMetrics} from './support/wave-metrics.mjs';
import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["\\widetilde{a+b+c}",38.34938,11.31479,0.83333],
  ["\\widetilde{a+z+c}",39.14803,10.20367,0.83333],
  ["\\widetilde{x+y+z}",40.51144,10.20367,1.94444],
  ["\\widetilde{x-y-z}",40.51144,10.20367,1.94444],
  ["\\widetilde{x-y+z}",40.51144,10.20367,1.94444],
  ["\\widetilde{A+B+C}",47.89359,11.20366,0.83333],
  ["\\widetilde{A-C+E}",47.76509,11.20366,0.83333],
  ["\\widetilde{a+b+c+d}",55.77638,11.31479,0.83333],
  ["\\widetilde{1+2+3}",39.44432,10.81479,0.83333],
  ["\\widetilde{1-2-3}",39.44432,10.81479,0.83333],
  ["\\widetilde{f+g+h}",41.30658,11.31479,1.94444],
  ["\\widetilde{i+j+k}",38.10074,11.31479,1.94444],
  ["\\widetilde{a-c-d}",39.26259,11.31479,0.83333],
  ["\\widetilde{a-a-a}",40.30194,10.20367,0.83333],
  ["\\widetilde{q+r+s}",38.74405,10.20367,1.94444],
  ["\\widetilde{m+n+p}",44.25801,10.20367,1.94444],
  ["\\widetilde{j+j+j}",38.51575,10.96559,1.94444],
  ["\\widetilde{a+b+c+d+e+f}",90.84918,11.31479,1.94444],
  ["\\widetilde{a+b+c+d+e+f+g}",108.19978,11.31479,1.94444],
  ["\\widetilde{a+b-c+d+e}",72.65479,11.31479,0.83333],
  ["\\widetilde{1+a+b}",39.02184,11.31479,0.83333],
  ["\\widetilde{1-2+a}",39.7302,10.81479,0.83333],
  ["\\widetilde{1+2+3+4}",56.66647,10.81479,0.83333],
  ["\\widetilde{u+v+w}",42.80312,10.20367,0.83333],
];
const source=samples.map(([s])=>'$$'+s+'$$').join('\n\n');
await test(async (page,k,f,q)=>{
  await page.evaluate(text=>loadFile({name:'排版.md',text}),source);
  const measure=async target=>{
    for(const size of [16,24,36,48]){
      const readings=await waveMetrics(target,size);
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        assert.ok(Math.abs(row.width-w)<.14&&Math.abs(row.above-h)<.48&&Math.abs(row.below-d)<.33,message);
        assert.ok(Math.abs(row.ink-23.33)<.04&&Math.abs(row.rise-2.21)<.04,message);
        assert.ok(Math.abs(row.offset)<.04&&Math.abs(row.top)<.15&&row.gap>1.45,message);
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
console.log('TeX operator clearance, italic widths and centered tilde on long sums and differences');
