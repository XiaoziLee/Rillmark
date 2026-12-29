import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath, amssymb and mathtools.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["\\begin{pmatrix*}[l]1&22\\\\[1pt]333&4\\end{pmatrix*}",49.72237,15,10],
  ["\\begin{bmatrix*}[l]1&22\\\\[1pt]333&4\\end{bmatrix*}",45.55568,15,10],
  ["\\begin{Bmatrix*}[l]1&22\\\\[1pt]333&4\\end{Bmatrix*}",50.0001,15,10],
  ["\\begin{pmatrix*}[l]1&22\\\\[2pt]333&4\\end{pmatrix*}",49.72237,15.5,10.5],
  ["\\begin{bmatrix*}[l]1&22\\\\[2pt]333&4\\end{bmatrix*}",45.55568,15.5,10.5],
  ["\\begin{Bmatrix*}[l]1&22\\\\[2pt]333&4\\end{Bmatrix*}",50.0001,15.5,10.5],
  ["\\begin{pmatrix*}[l]1&22\\\\[3pt]333&4\\end{pmatrix*}",50.83345,17.50014,12.50015],
  ["\\begin{bmatrix*}[l]1&22\\\\[3pt]333&4\\end{bmatrix*}",46.6668,17.50014,12.50015],
  ["\\begin{Bmatrix*}[l]1&22\\\\[3pt]333&4\\end{Bmatrix*}",51.11125,17.50014,12.50015],
  ["\\begin{pmatrix*}[l]1&22\\\\[4pt]333&4\\end{pmatrix*}",50.83345,17.50014,12.50015],
  ["\\begin{bmatrix*}[l]1&22\\\\[4pt]333&4\\end{bmatrix*}",46.6668,17.50014,12.50015],
  ["\\begin{Bmatrix*}[l]1&22\\\\[4pt]333&4\\end{Bmatrix*}",51.11125,17.50014,12.50015],
  ["\\begin{pmatrix*}[l]1&22\\\\[5pt]333&4\\end{pmatrix*}",50.83345,17.50014,12.50015],
  ["\\begin{bmatrix*}[l]1&22\\\\[5pt]333&4\\end{bmatrix*}",46.6668,17.50014,12.50015],
  ["\\begin{Bmatrix*}[l]1&22\\\\[5pt]333&4\\end{Bmatrix*}",51.11125,17.50014,12.50015],
  ["\\begin{pmatrix*}[l]1&22\\\\[6pt]333&4\\end{pmatrix*}",50.83345,17.50014,12.50015],
  ["\\begin{bmatrix*}[l]1&22\\\\[6pt]333&4\\end{bmatrix*}",46.6668,17.50014,12.50015],
  ["\\begin{Bmatrix*}[l]1&22\\\\[6pt]333&4\\end{Bmatrix*}",51.11125,17.50014,12.50015],
  ["\\begin{pmatrix*}[l]1&22\\\\[8pt]333&4\\end{pmatrix*}",50.83345,18.5,13.5],
  ["\\begin{bmatrix*}[l]1&22\\\\[8pt]333&4\\end{bmatrix*}",46.6668,18.5,13.5],
  ["\\begin{Bmatrix*}[l]1&22\\\\[8pt]333&4\\end{Bmatrix*}",51.11125,18.5,13.5],
  ["\\begin{pmatrix*}[l]1&22\\\\[10pt]333&4\\end{pmatrix*}",52.5001,20.50017,15.50017],
  ["\\begin{bmatrix*}[l]1&22\\\\[10pt]333&4\\end{bmatrix*}",48.33345,20.50017,15.50017],
  ["\\begin{Bmatrix*}[l]1&22\\\\[10pt]333&4\\end{Bmatrix*}",52.77788,20.50018,15.50018],
];
const source=samples.map(([s])=>'$$'+s+'$$').join('\n\n');
await test(async (page,k,f,q)=>{
  await page.evaluate(text=>loadFile({name:'排版.md',text}),source);
  const measure=async target=>{
    for(const size of [16,24,36,48]){
      const readings=await target.locator('math').evaluateAll(async(ms,px)=>{
        for(const m of ms){
          if(CSS.supports('-moz-appearance:none')){
            m.parentElement.style.whiteSpace='nowrap';
            m.parentElement.style.minWidth='max-content';
          }
          m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
        }
        ms[0].getBoundingClientRect();
        await document.fonts.ready;
        const rect=e=>e.getBoundingClientRect();
        return ms.map(m=>{
          const box=rect(m);
          const pt=v=>v/px*10;
          const width=pt(box.width);
          const table=m.querySelector('.rm-matrix-fence > mtable'),frame=rect(table.parentElement);
          const [a,b,c,d]=[...table.querySelectorAll('mn')].map(rect);
          const left=pt(rect(table).left-frame.left),right=pt(frame.right-rect(table).right);
          const between=pt(Math.min(b.left,d.left)-Math.max(a.right,c.right));
          const rows=[...table.querySelectorAll('mtr')].map(r=>pt(rect(r).height));
          const signs=[...m.querySelectorAll('.rm-matrix-fence > mo')].map(r=>pt(rect(r).height));
          return {width,height:pt(frame.height),rows,left,right,between,signs};
        });
      },size);
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        const skip=[1,2,3,4,5,6,8,10][Math.floor(i/3)];
        const nominal=skip<=2?24:skip<=8?30:36;
        assert.ok(Math.abs(row.width-w)<.12&&Math.abs(row.height-h-d)<.31,message);
        assert.ok(Math.abs(row.left-row.right)<.1&&row.left>5&&Math.abs(row.between-10)<.09,message);
        assert.ok(row.signs.length===2&&row.signs.every(v=>Math.abs(v-nominal)<.15),message);
        assert.ok(Math.abs(row.rows[0]-12)<.2&&Math.abs(row.rows[1]-12-skip)<.2,message);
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
console.log('TeX row heights, column spacing and optical fences with eight explicit matrix skips');
