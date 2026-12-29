import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath + mathtools.
// \setbox0=\hbox{$\textstyle\begin{psmallmatrix}1&22\\333&4\end{psmallmatrix}$}
// \typeout{\the\wd0,\the\ht0,\the\dp0} gives 33.81865pt,7.76111pt,2.76111pt.
// The same rows in the other environments retain the 6pt baseline skip.
const widths={p:33.81865,b:31.59642,B:36.04088,v:31.59642,V:36.04088,bare:26.04085};
const md=Object.keys(widths).map(kind=>{
  const env=(kind==='bare'?'':kind)+'smallmatrix';
  return '前 $\\begin{'+env+'}1&22\\\\333&4\\end{'+env+'}$ 后';
}).join('\n\n');

await test(async(p,k,f,q)=>{
  await p.evaluate(text=>{state.inline=true;loadFile({name:'矩阵度量.md',text})},md);
  const measure=async target=>{
    for(const px of [16,24,32,48]){
      const metrics=await target.locator('p math').evaluateAll(async (rows,px)=>{
        for(const m of rows){m.style.fontSize=px+'px';m.parentElement.style.whiteSpace='nowrap'}
        rows[0].getBoundingClientRect();await document.fonts.ready;
        const rect=node=>node.getBoundingClientRect(),mid=b=>(b.top+b.bottom)/2;
        const pt=n=>+(n/px*10).toFixed(3);
        return rows.map(m=>{
          const frame=rect(m.firstElementChild),table=rect(m.querySelector('.rm-small-digits > mtable'));
          const [a,b]=[...m.querySelectorAll('mtr > mtd:first-child > mpadded')].map(rect);
          const fence=m.querySelector('mo');
          return [frame.width,table.height,b.top-a.top,fence?mid(table)-mid(rect(fence)):0].map(pt);
        });
      },px);
      assert.equal(metrics.length,6);
      if(process.env.RILLMARK_MATH_METRICS)console.log(px,JSON.stringify(metrics));
      for(const [i,[width,height,gap,axis]] of metrics.entries()){
        const why=px+' '+Object.keys(widths)[i]+' '+JSON.stringify(metrics[i]);
        assert.ok(Math.abs(width-Object.values(widths)[i])<.26,why);
        assert.ok(Math.abs(height-10.52222)<.12,why);
        assert.ok(Math.abs(gap-6)<.1,why);
        assert.ok(Math.abs(axis)<.6,why);
      }
    }
  };
  await measure(q('#paper'));
  assert.equal(await p.evaluate(()=>serialized()),md);
  const saved=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await saved).path(),'utf8');
  const copy=await p.context().browser().newPage();
  try{await copy.setContent(html);await measure(copy.locator('article'))}finally{await copy.close()}
});
console.log('Two-row numeric smallmatrix grids use 7pt digits and 6pt row spacing with natural delimiters in reading and saved HTML');
