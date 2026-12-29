import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["f(x)",19.46533,7.5,2.5],
  ["f(t)",17.36118,7.5,2.5],
  ["f(x,y)",29.17134,7.5,2.5],
  ["f(a)+f(b)",49.2998,7.5,2.5],
  ["f(x)=x^2",42.99995,8.64003,2.5],
  ["f(y)=y+1",54.82863,7.5,2.5],
  ["g(f(x))",32.3716,7.5,2.5],
  ["f(f(x))",33.2154,7.5,2.5],
  ["f(x)+f(x)",51.1528,7.5,2.5],
  ["f(x)f(y)",38.47699,7.5,2.5],
  ["yf(x)",24.72693,7.5,2.5],
  ["2f(x)",24.46535,7.5,2.5],
  ["\\max_{x\\ge0}f(x)",39.74313,7.5,8.76321],
  ["\\min_{x\\le0}f(x)",37.79868,7.5,8.76321],
  ["\\lim_{x\\to0}f(x)",37.62506,7.5,7.17776],
  ["\\sup_{x\\ge0}f(x)",36.18755,7.5,10.70766],
  ["\\int f(x)\\,dx",43.71873,13.61122,8.61124],
  ["\\mathrm{f}(x)",16.54865,7.5,2.5],
  ["f^2(x)",23.95146,8.64003,2.5],
  ["g(x)",18.62154,7.5,2.5],
  ["\\text{f(x)}",16.11118,7.5,2.5],
  ["f\\left(x\\right)",21.13196,7.5,2.5],
  ["f'(x)",22.27089,8.01782,2.5],
];
const source=samples.map(([s])=>'$$'+s+'$$').join('\n\n');
await test(async (page,k,f,q)=>{
  await page.evaluate(text=>loadFile({name:'排版.md',text}),source);
  const measure=async target=>{
    for(const size of [16,24,36,48]){
      const readings=await target.locator('math').evaluateAll(async(ms,px)=>{
        for(const m of ms){
          // Keep operators and the following operand on one line, even
          // when Gecko recomputes a parent width after a zoom change.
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
          const advance=[...m.querySelectorAll('mi.rm-kern-f')].map(f=>{
            const open=f.nextElementSibling||f.parentElement.nextElementSibling;
            if(open?.textContent!=='(')throw Error('No ordinary opening parenthesis');
            return pt(rect(open).left-rect(f).left);
          });
          return {width,advance};
        });
      },size);
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        if(i>=17)return assert.equal(row.advance.length,0,message);
        assert.equal(row.advance.length,expr.split('f(').length-1,message);
        // 10pt cmmi10 incl. the italic correction for an f with no scripts.
        for(const a of row.advance)assert.ok(Math.abs(a-5.97226)<.04,message);
        if([0,1,3,7,8,11,12,13,14].includes(i))assert.ok(Math.abs(row.width-w)<.1,message);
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
console.log('Italic f clears following parentheses in expressions, nested functions, limits and offline HTML');
