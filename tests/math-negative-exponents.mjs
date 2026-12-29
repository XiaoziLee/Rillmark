import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb. Each row records
// \wd0, \ht0, \dp0 of \setbox0=\hbox{$\displaystyle ...$}.
const samples=[
  ["\\lim_{x\\to 0^+}\\frac{1-e^{-x}}{x}",59.36186,14.72734,8],
  ["\\lim_{x\\to 0^-}\\frac{1-e^{-x}}{x}",59.63962,14.72734,8],
  ["\\frac{1-e^{-x}}{x}",35.56316,14.72734,6.85951],
  ["\\frac{1-e^{-n}}{n}",35.97176,14.72734,6.85951],
  ["\\frac{1-e^{-t}}{t}",34.04927,14.72734,6.85951],
  ["\\frac{1-e^{-a}}{a}",35.36607,14.72734,6.85951],
  ["\\frac{a-e^{-x}}{x}",35.84903,14.72734,6.85951],
  ["\\frac{1+e^{-x}}{x}",35.56316,14.72734,6.85951],
  ["\\frac{e^{-x}}{x}",18.341,14.72734,6.85951],
  ["\\frac{e^{-x}-1}{x}",35.56316,14.72734,6.85951],
  ["\\frac{e^{-t}-1}{t}",34.04927,14.72734,6.85951],
  ["\\frac{1-e^{-2x}}{x}",39.54929,14.9051,6.85951],
  ["\\frac{1-2^{-x}}{x}",35.9069,14.72734,6.85951],
  ["\\frac{1-e^x}{x}",29.31314,13.40788,6.85951],
  ["1-e^{-x}",33.16316,8.46227,0.83333],
];
const source=samples.map(([s])=>'$$'+s+'$$').join('\n\n');
await test(async(page,k,f,q)=>{
  await page.evaluate(text=>loadFile({name:'单侧极限.md',text}),source);
  const measure=async target=>{
    for(const size of [16,24,36,48]){
      const measurements=await target.locator('math').evaluateAll(async(list,px)=>{
        const rect=x=>x.getBoundingClientRect();
        for(const m of list){
          m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
          m.append(document.createElementNS(m.namespaceURI,'mspace'));
        }
        rect(list[0]);await document.fonts.ready;
        return list.map(m=>{
          const script=m.querySelector('.rm-neg-exp');
          const box=rect(m),y=rect(m.lastElementChild).top;
          if(!script){m.lastElementChild.remove();return null;}
          const op=rect(script.querySelector('mo')),v=rect(script.querySelector('mi'));
          m.lastElementChild.remove();
          const pt=n=>n*10/px;
          // Measure the unmodified row. Gecko adds thin space between
          // an isolated fraction and the temporary baseline marker.
          return {width:pt(rect(m).width),above:pt(y-box.top),below:pt(box.bottom-y),
            script:script.textContent,gap:pt(v.left-op.right),rise:pt(y-v.bottom)};
        });
      },size);
      assert.equal(measurements.length,samples.length);
      measurements.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i],message=JSON.stringify({expr,w,h,d,size,row});
        if(i>=11)return assert.equal(row,null,message);
        assert.match(row.script,/^−[a-z]$/,message);
        assert.ok(row.gap>=0&&row.gap<.8&&row.rise>8,message);
        assert.ok(Math.abs(row.width-w)<.33,message);
        // Gecko returns its surrounding text line as the math bounding box.
        if(process.env.RILLMARK_ENGINE!=='firefox'){
          assert.ok(Math.abs(row.above-h)<.4,message);
          assert.ok(Math.abs(row.below-d)<.35,message);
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
console.log('Negative exponents in display numerators keep TeX spacing in the editor and styled HTML');
