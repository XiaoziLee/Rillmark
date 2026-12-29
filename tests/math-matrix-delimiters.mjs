import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath, amssymb and mathtools.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["\\begin{pmatrix*}[r]1&22\\\\333&4\\end{pmatrix*}",49.72237,14.5001,9.50012],
  ["\\begin{pmatrix*}[l]1&22\\\\333&4\\end{pmatrix*}",49.72237,14.5001,9.50012],
  ["\\begin{pmatrix*}[c]1&22\\\\333&4\\end{pmatrix*}",49.72237,14.5001,9.50012],
  ["\\begin{bmatrix*}[r]1&22\\\\333&4\\end{bmatrix*}",45.55568,14.5001,9.50012],
  ["\\begin{bmatrix*}[l]1&22\\\\333&4\\end{bmatrix*}",45.55568,14.5001,9.50012],
  ["\\begin{bmatrix*}[c]1&22\\\\333&4\\end{bmatrix*}",45.55568,14.5001,9.50012],
  ["\\begin{Bmatrix*}[r]1&22\\\\333&4\\end{Bmatrix*}",50.0001,14.5001,9.50012],
  ["\\begin{Bmatrix*}[l]1&22\\\\333&4\\end{Bmatrix*}",50.0001,14.5001,9.50012],
  ["\\begin{Bmatrix*}[c]1&22\\\\333&4\\end{Bmatrix*}",50.0001,14.5001,9.50012],
  ["\\begin{pmatrix}1&22\\\\333&4\\end{pmatrix}",49.72237,14.5001,9.50012],
  ["\\begin{bmatrix}1&22\\\\333&4\\end{bmatrix}",45.55568,14.5001,9.50012],
  ["\\begin{Bmatrix}1&22\\\\333&4\\end{Bmatrix}",50.0001,14.5001,9.50012],
  ["\\begin{pmatrix*}[r]a&b\\\\c&d\\end{pmatrix*}",35.21304,14.5001,9.50012],
  ["\\begin{pmatrix*}[l]a&b\\\\c&d\\end{pmatrix*}",35.21304,14.5001,9.50012],
  ["\\begin{pmatrix*}[c]a&b\\\\c&d\\end{pmatrix*}",35.21304,14.5001,9.50012],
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
          m.append(document.createElementNS(m.namespaceURI,'mspace'));
        }
        ms[0].getBoundingClientRect();
        await document.fonts.ready;
        const rect=e=>e.getBoundingClientRect();
        return ms.map(m=>{
          const box=rect(m),y=rect(m.lastElementChild).top;
          m.lastElementChild.remove();
          const pt=v=>v/px*10;
          const table=m.querySelector('.rm-matrix-fence > mtable'),grid=rect(table);
          // Gecko's outer inline box is one text line. Its MathML row
          // includes the actual table plus the two stretchy signs.
          const frame=CSS.supports('-moz-appearance:none')?rect(table.parentElement):box;
          const width=pt(box.width),above=pt(y-frame.top),below=pt(frame.bottom-y);
          const [a,b,c,d]=[...table.querySelectorAll('mn,mi')].map(rect);
          const gap=pt(Math.min(b.left,d.left)-Math.max(a.right,c.right));
          const margins=[pt(grid.left-box.left),pt(box.right-grid.right)];
          const baseline=table.querySelector('mi')?
            Math.max(Math.abs(pt(a.bottom-b.bottom)),Math.abs(pt(c.bottom-d.bottom))):0;
          return {width,above,below,gap,margins,baseline};
        });
      },size);
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        assert.ok(Math.abs(row.width-w)<.11&&Math.abs(row.above+row.below-h-d)<.19,message);
        assert.ok(Math.abs(row.gap-10)<.09,message);
        assert.ok(row.baseline<.1,message);
        assert.ok(Math.abs(row.margins[0]-row.margins[1])<.09&&row.margins[0]>5,message);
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
console.log('TeX advance and column separation for 15 plain and star matrices at four sizes in live and exported pages');
