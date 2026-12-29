import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

// 10pt article, amsmath, amssymb. See math-reference.mjs for the hbox
// procedure. The 3pt AMS jot separates rows independently of a custom skip.
const samples=[
  ["\\begin{alignedat}{2}x&=1&z&=a\\\\aa&=b&z&=2\\end{alignedat}",52.61443,16,11],
  ["\\begin{alignedat}{2}x&=1&\\quad z&=a\\\\aa&=b&\\quad z&=2\\end{alignedat}",62.61444,16,11],
  ["\\begin{alignedat}{1}x&=1\\\\y&=2\\end{alignedat}",24.04851,16,11],
  ["\\begin{alignedat}{1}x&=1\\\\[6pt]y&=2\\end{alignedat}",24.04851,19,14],
  ["\\begin{alignedat}{1}x&=a\\end{alignedat}",24.33438,8.5,3.5],
  ["\\begin{alignedat}{1}x&=a\\\\y&=b\\\\z&=c\\end{alignedat}",24.33438,23.5,18.5],
  ["\\begin{alignedat}{1}x&=1\\\\y&=2\\\\[3pt]z&=3\\\\u&=4\\end{alignedat}",24.05782,32.5,27.5],
  ["\\begin{aligned}x&=1\\\\y&=2\\end{aligned}",24.04851,16,11],
  ["\\begin{aligned}x&=1\\\\[6pt]y&=2\\end{aligned}",24.04851,19,14],
  ["\\begin{aligned}x&=a\\\\y&=b\\\\z&=c\\end{aligned}",24.33438,23.5,18.5],
  ["\\begin{aligned}x&=a\\\\y&=b\\\\z&=c\\\\u&=d\\end{aligned}",24.34369,31,26],
  ["\\begin{aligned}x&=1&z&=a\\\\aa&=b&z&=2\\end{aligned}",62.61443,16,11],
  ["\\begin{aligned}x&=\\frac{1}{2}\\\\y&=\\frac{a}{b}\\end{aligned}",26.73438,23.49959,18.49957],
  ["\\begin{alignedat}{2}x&=1&z&=a\\\\[.4em]aa&=b&z&=2\\end{alignedat}",52.61443,17.99997,12.99997],
  ["\\begin{alignedat}{1}x&=\\frac{1}{2}\\\\y&=\\frac{a}{b}\\end{alignedat}",26.73438,23.49959,18.49957],
];
const source=samples.map(([s])=>'$$'+s+'$$').join('\n\n');
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'行距.md',text}),source);
  const measure=async target=>{
    for(const size of [16,24,36,48]){
      const rows=await target.locator('math mtable[data-ams-rows]').evaluateAll(async(tables,px)=>{
        for(const table of tables)table.closest('math').style.fontSize=px+'px';
        tables[0].getBoundingClientRect();
        await document.fonts.ready;
        const box=e=>e.getBoundingClientRect();
        const pt=v=>10*v/px;
        return tables.map(table=>{
          const frame=box(table);
          const lines=[...table.children].map(r=>{
            const signs=[...r.querySelectorAll('mo')].filter(m=>m.textContent==='=');
            return signs.map(e=>[pt(box(e).left-frame.left),pt(box(e).top-frame.top)]);
          });
          return {lines,width:pt(frame.width),height:pt(frame.height)};
        });
      },size);
      assert.equal(rows.length,samples.length);
      rows.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const info=JSON.stringify({size,expr,w,h,d,row});
        const fraction=expr.includes('\\frac');
        assert.ok(Math.abs(row.width-w)<.5,info);
        assert.ok(Math.abs(row.height-h-d)<(fraction ? .85 : .09),info);
        row.lines.forEach((line,j)=>{
          line.forEach(([left,top],index)=>{
            assert.ok(Math.abs(left-row.lines[0][index][0])<.04,info);
            assert.ok(Math.abs(top-line[0][1])<.04,info);
          });
          if(j<1||fraction)return;
          const skip=expr.includes('[6pt]')?6:expr.includes('[.4em]')?4:expr.includes('[3pt]')&&j===2?3:0;
          assert.ok(Math.abs(line[0][1]-row.lines[j-1][0][1]-15-skip)<.05,info);
        });
      });
    }
  };
  await measure(q('#paper'));
  const saved=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const copy=await p.context().browser().newPage();
  try{
    await copy.setContent(await readFile(await (await saved).path(),'utf8'));
    await measure(copy);
  }finally{await copy.close()}
  assert.equal(await p.evaluate(()=>state.text),source);
});
console.log('TeX alignments use common column baselines and independent row skips in the editor and exported HTML');
