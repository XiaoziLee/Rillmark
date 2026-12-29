import {waveMetrics} from './support/wave-metrics.mjs';
import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["\\widetilde{AB}",15.58682,10.02777,0],
  ["\\widetilde{ABC}",23.44931,11.20366,0],
  ["\\widetilde{ABCD}",32.00626,11.20366,0],
  ["\\widetilde{CC}",15.72498,10.02777,0],
  ["\\widetilde{ABCDEF}",47.78403,11.20366,0],
  ["\\widetilde{XYZ}",24.63889,11.20366,0],
  ["\\widetilde{PQ}",15.71458,10.02777,1.94444],
  ["\\widetilde{PQR}",23.38474,11.20366,1.94444],
  ["\\widetilde{MN}",19.91663,10.02777,0],
  ["\\widetilde{EF}",15.77777,10.02777,0],
  ["\\widetilde{XYZW}",35.47223,11.20366,0],
  ["\\widetilde{XY}",17.09721,10.02777,0],
  ["\\widetilde{BBB}",24.26042,11.20366,0],
  ["\\widetilde{MW}",21.625,10.45372,0],
  ["\\widetilde{II}",10.36108,10.02777,0],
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
        // TeX advances are not the same as the visible glyph widths. The
        // 18.89pt ink only appears when the nucleus is at least 20pt wide.
        const ink=w<14.44?10:w<20?14.44:w<23.33?18.89:23.33;
        const rise=w<20?1.27:w<23.33?1.91:2.21;
        assert.ok(Math.abs(row.width-w)<.1&&Math.abs(row.above-h)<.78&&Math.abs(row.below-d)<.6,message);
        assert.ok(Math.abs(row.ink-ink)<.04&&Math.abs(row.rise-rise)<.04,message);
        assert.ok(Math.abs(row.offset)<.04&&Math.abs(row.top)<.16&&row.gap>.65,message);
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
console.log('TeX italic correction and optical waves on 15 capital runs in preview and HTML');
