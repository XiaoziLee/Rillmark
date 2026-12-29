import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, amsmath + amssymb. Height and depth, separately, at
// 10pt using \setbox0=\hbox{$\displaystyle ...$} and \the\ht0, \the\dp0.
const rows=[
  ["\\overbrace{a+b+c}^{n=3}",21.6555,0.83333],
  ["\\underbrace{a+b+c}_{n=3}",6.94444,15.21106],
  ["\\overbrace{a+b+c}^{k=3}",22.0055,0.83333],
  ["\\underbrace{a+b+c}_{k=3}",6.94444,15.56105],
  ["\\overbrace{a+b+c}^{i=1}",21.77632,0.83333],
  ["\\underbrace{a+b+c}_{i=1}",6.94444,15.33188],
  ["\\overbrace{a+b+c}^{j=2}",22.24855,0.83333],
  ["\\underbrace{a+b+c}_{j=2}",6.94444,16.69298],
  ["\\overbrace{a+b+c}^{p=4}",22.12773,0.83333],
  ["\\underbrace{a+b+c}_{p=4}",6.94444,16.57216],
  ["\\overbrace{a+b+c}^{m=10}",21.6555,0.83333],
  ["\\underbrace{a+b+c}_{m=10}",6.94444,15.21106],
  ["\\overbrace{a+b+c}^{r=0}",21.6555,0.83333],
  ["\\underbrace{a+b+c}_{r=0}",6.94444,15.21106],
  ["\\overbrace{a+b+c}^{t=2}",21.6555,0.83333],
  ["\\underbrace{a+b+c}_{t=2}",6.94444,15.21106],
  ["\\overbrace{a+b+c}^{a=3}",21.6555,0.83333],
  ["\\underbrace{a+b+c}_{a=3}",6.94444,15.21106],
  ["\\overbrace{a+b+c}^{b=1}",22.0055,0.83333],
  ["\\underbrace{a+b+c}_{b=1}",6.94444,15.56105],
  ["\\overbrace{a+b+c}^{f=3}",22.47772,0.83333],
  ["\\underbrace{a+b+c}_{f=3}",6.94444,16.92215],
  ["\\overbrace{a+b+c}^{n=3}=\\underbrace{a+b+c}_{k=3}",21.6555,15.56105],
  ["\\overbrace{a+b+c}^{n=3}=\\underbrace{d+e+f}_{k=3}",21.6555,16.67216],
  ["\\overbrace{x+y+z+w+u+v}^{n=3}=\\underbrace{x+y+z+w+u+v}_{k=3}",20.54439,16.67216],
];
const source=rows.map(([tex])=>'$$'+tex+'$$').join('\n\n');
await test(async(page,k,f,q)=>{
  await page.evaluate(text=>loadFile({name:'counts.md',text}),source);
  const check=async target=>{
    for(const size of [24,36,48]){
      const metrics=await target.locator('math').evaluateAll(async (ms,px)=>{
        for(const m of ms){
          m.style.cssText='white-space:nowrap;display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
          m.append(document.createElementNS(m.namespaceURI,'mspace'));
        }
        ms[0].getBoundingClientRect();await document.fonts.ready;
        const rect=e=>e.getBoundingClientRect(),pt=n=>n*10/px;
        return ms.map(m=>{
          const baseline=rect(m.lastElementChild).top;
          const box=rect(m),gecko=CSS.supports('-moz-appearance:none');
          const labels=[...m.querySelectorAll('mrow[class^=rm-count-]')];
          const gaps=labels.map(label=>{
            const mark=label.previousElementSibling.lastElementChild;
            const ink=rect(gecko?mark:mark.querySelector('mtext'));
            return pt(label.parentElement.localName==='mover'?ink.top-rect(label).bottom:rect(label).top-ink.bottom);
          });
          m.lastElementChild.remove();
          return {above:pt(baseline-box.top),below:pt(box.bottom-baseline),gaps,gecko};
        });
      },size);
      assert.equal(metrics.length,rows.length);
      metrics.forEach(({above,below,gaps,gecko},i)=>{
        const [tex,h,d]=rows[i],detail=JSON.stringify({size,tex,h,d,above,below,gaps});
        assert.equal(gaps.length,tex.match(/brace/g).length,detail);
        assert.ok(gaps.every(gap=>gap>=-.7&&gap<5),detail);
        // Gecko exposes an ordinary text line for inline math.
        // The companion pixel test checks its full-size ink separation.
        if(gecko)return;
        assert.ok(Math.abs(h-above)<.57&&Math.abs(d-below)<.57,detail);
      });
    }
  };
  await check(q('#paper'));
  const download=page.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await download).path(),'utf8');
  const output=await page.context().browser().newPage();
  try{await output.setContent(html);await check(output);}finally{await output.close();}
  assert.equal(await page.evaluate(()=>state.text),source);
});
console.log('TeX brace count labels, ascenders and descenders in editor and styled HTML');
