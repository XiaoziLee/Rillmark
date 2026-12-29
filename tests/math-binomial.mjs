import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["\\left(\\frac ab\\right)^2+\\binom{m}k",59.84103,14.5001,9.50012],
  ["\\binom{m}{k}",23.50243,14.5001,9.50012],
  ["\\binom{n}{k}",20.72464,14.5001,9.50012],
  ["\\binom{3}{2}",19.7223,14.5001,9.50012],
  ["\\dbinom{n}{k}",20.72464,14.5001,9.50012],
  ["\\tbinom{n}{k}",14.11005,8.50005,3.50006],
  ["\\left(\\frac ab\\right)^2",24.11647,13.53899,6.85951],
  ["\\left(\\frac ab\\right)",19.63034,11.50008,6.85951],
  ["\\left(\\frac12\\right)^2",26.60843,16.53902,9.50012],
  ["\\left(\\frac12\\right)",22.1223,14.5001,9.50012],
  ["\\binom{n}{0}+\\binom{n}{1}",53.67142,14.5001,9.50012],
  ["\\binom{n+1}{k-1}",37.9468,14.5001,9.50012],
  ["\\binom{m+n}{r}",41.72691,14.5001,9.50012],
  ["\\binom{n}{k}=\\frac{n!}{k!(n-k)!}",79.0574,14.5001,9.50012],
  ["\\left(\\frac{x}{y}\\right)",22.83755,14.5001,9.50012],
  ["\\binom{100}{53}",29.72234,14.5001,9.50012],
  ["\\binom{n}{k}+\\binom{n}{k+1}=\\binom{n+1}{k+1}",121.69208,14.5001,9.50012],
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
          const delimiters=[...m.querySelectorAll('mo.rm-round')].map(e=>{
            const r=rect(e);
            return {height:pt(r.height),minimum:e.getAttribute('minsize'),maximum:e.getAttribute('maxsize')};
          });
          return {width,above,below,delimiters};
        });
      },size);
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        assert.ok(Math.abs(row.width-w)<.75,message);
        assert.ok(Math.abs(row.above-h)<.64&&Math.abs(row.below-d)<.68,message);
        assert.ok(row.delimiters.length>=2&&row.delimiters.length%2===0,message);
        for(let j=0;j<row.delimiters.length;j+=2){
          const a=row.delimiters[j],b=row.delimiters[j+1];
          assert.ok((a.minimum||a.maximum)&&Math.abs(a.height-b.height)<.05,message);
          assert.equal(a.minimum,b.minimum);
          assert.equal(a.maximum,b.maximum);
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
console.log('Round delimiters, binomial sizes and baseline checks against LaTeX in live and exported formulas');
