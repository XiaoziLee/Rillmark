import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["\\widetilde{x}",5.71527,7.22223,0],
  ["\\widetilde{y}",5.2616,7.22223,1.94444],
  ["\\widetilde{z}",5.0903,7.22223,0],
  ["\\widetilde{A}",7.50002,9.75,0],
  ["\\widetilde{B}",8.0868,9.75,0],
  ["\\widetilde{b}",4.29166,9.86113,0],
  ["\\widetilde{t}",3.61111,9.06747,0],
  ["\\widetilde{\\alpha}",6.43404,7.22223,0],
  ["\\widetilde{2}",5.00002,9.36113,0],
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
          const wave=m.querySelector('.rm-short-wave'),letter=rect(wave.previousElementSibling);
          const mark=rect(wave.querySelector('mtext'));
          return {width,above,below,stroke:pt(mark.height),advance:pt(mark.width),
            gap:pt(letter.top-mark.bottom),shift:pt(mark.left+mark.right-letter.left-letter.right)};
        });
      },size);
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        assert.ok(Math.abs(row.width-w)<.52,message);
        assert.ok(Math.abs(row.above-h)<.23&&Math.abs(row.below-d)<.18,message);
        // dvisvgm glyph has 5.5293 × 1.1357 bp at 9.96264 bp/em.
        assert.ok(Math.abs(row.stroke-1.14)<.02&&Math.abs(row.advance-5.55)<.02,message);
        assert.ok(row.gap>1.4&&row.gap<2&&Math.abs(row.shift)<.03,message);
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
console.log('Single-character wide tilde, optical thickness and clearance above Latin, Greek and digits');
