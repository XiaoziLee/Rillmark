import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["\\lim_{n\\to \\infty}\\left(1+\\frac{1}{n}\\right)^n=e",86.33405,15.0418,9.50012],
  ["\\lim_{n\\to \\infty}\\left(1+\\frac{1}{n}\\right)^n",68.34456,15.0418,9.50012],
  ["\\lim_{n\\to \\infty}\\left(1+\\frac{r}{n}\\right)^n",65.56673,12.04176,7],
  ["\\lim_{x\\to \\infty}\\left(1+\\frac{1}{x}\\right)^x",67.24028,15.0418,9.50012],
  ["\\lim_{k\\to \\infty}\\left(1+\\frac{1}{k}\\right)^k",66.81673,16.889,9.50012],
  ["\\lim_{n\\to \\infty}\\left(1-\\frac{1}{n}\\right)^n",68.34456,15.0418,9.50012],
  ["\\left(1+\\frac{1}{n}\\right)^n",45.79012,15.0418,9.50012],
  ["\\left(1+\\frac{1}{n}\\right)",40.34679,14.5001,9.50012],
  ["\\left(x+\\frac{y}{z}\\right)^2",42.02959,13.53899,6.85951],
  ["\\left(1+\\frac{1}{n}\\right)^2",44.83292,16.53902,9.50012],
  ["\\lim_{n\\to \\infty}\\left(1+\\frac{a}{n}\\right)^n=e^a",88.39386,12.04176,7],
  ["1+\\frac{1}{n}",25.6245,13.20952,6.85951],
  ["\\left(\\frac{n-1}{n}\\right)^n",45.79012,15.0418,9.50012],
  ["\\lim_{n\\to\\infty}",20.88782,6.94444,7],
  ["\\lim_{x\\to\\infty}",20.47922,6.94444,7],
  ["\\left(\\frac{a}{b}+\\frac{b}{a}\\right)^2",46.80232,16.53902,9.50012],
];
const source=samples.map(([s])=>'$$'+s+'$$').join('\n\n');
await test(async (page,k,f,q)=>{
  await page.evaluate(text=>loadFile({name:'排版.md',text}),source);
  const measure=async target=>{
    for(const size of [16,24,36,48]){
      const readings=await target.locator('math').evaluateAll(async(ms,px)=>{
        for(const m of ms){
          m.parentElement.style.whiteSpace='nowrap';
          m.parentElement.style.minWidth='max-content';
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
          const fences=[...m.querySelectorAll('mo.rm-round:is([minsize],[maxsize])')];
          if(fences.length!==2)return {count:fences.length};
          const [open,close]=fences;
          const frac=open.parentElement.querySelector('mfrac');
          const ink=pt(Math.max(rect(frac.firstElementChild).width,rect(frac.lastElementChild).width));
          return {width,above,below,count:fences.length,height:pt(rect(open).height),
            pair:pt(Math.abs(rect(open).height-rect(close).height)),
            gap:pt(rect(frac).width)-ink,short:open.hasAttribute('maxsize')};
        });
      },size);
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        if(i>=11)return assert.equal(row.count,0,message);
        assert.equal(row.count,2,message);
        const short=[2,8,10].includes(i);
        assert.equal(row.short,short,message);
        assert.ok(row.pair<.03&&Math.abs(row.gap-2.4)<.06,message);
        assert.ok(Math.abs(row.width-w)<(i<2 ? .38 : 1),message);
        // On Gecko the line containing the math reports the body line
        // height. The bracket pair is independent of that text line.
        if(process.env.RILLMARK_ENGINE!=='firefox')
          assert.ok(Math.abs(row.above-h)<.25&&Math.abs(row.below-d)<.25,message);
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
console.log('Fraction offsets inside powered parentheses keep TeX side clearances and paired heights');
