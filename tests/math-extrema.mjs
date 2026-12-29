import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["\\max_{x\\ge 0}f(x)",39.74313,7.5,8.76321],
  ["\\min_{x\\le 0}f(x)",37.79868,7.5,8.76321],
  ["\\max_{x\\ge0}x",25.99307,4.30554,8.76321],
  ["\\max_{x\\ge0}",18.61118,4.30554,8.76321],
  ["\\max_{x\\le0}x",25.99307,4.30554,8.76321],
  ["\\sup_{x\\ge0}x",22.43748,4.30554,10.70766],
  ["\\inf_{x\\ge0}x",22.15277,6.94444,8.76321],
  ["\\max_{x>0}x",25.99307,4.30554,7.70749],
  ["\\max_{i}x_i",29.32236,4.30554,7.29858],
  ["\\min_{1\\le i\\le n}x_i",34.96996,6.67859,8.76321],
  ["\\max_{0\\le x\\le1}f(x)",46.13898,7.5,8.76321],
  ["\\max_{x\\in S}f(x)",39.74313,7.5,7.97972],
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
          const condition=m.querySelector('.rm-comparison')?.parentElement;
          if(!condition)return {native:true};
          const base=condition.previousElementSibling,op=base.textContent;
          const mark=document.createElementNS(m.namespaceURI,'mspace');
          condition.append(mark);const baseline=pt(rect(mark).top-y);mark.remove();
          const center=e=>rect(e).left+rect(e).width/2;
          const offset=pt(center(condition)-center(base));
          return {width,above,below,baseline,offset,op};
        });
      },size);
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        if(i>=7)return assert.equal(row.native,true,message);
        const baseline=6.46494+(row.op==='sup' ? 1.94444 : 0);
        assert.ok(Math.abs(row.baseline-baseline)<.045&&Math.abs(row.offset)<.03,message);
        assert.ok(Math.abs(row.width-w)<.08,message);
        // Gecko returns the outer text line for inline MathML, including
        // formulas with lower limits. Its actual marker is checked above.
        if(process.env.RILLMARK_ENGINE!=='firefox')assert.ok(Math.abs(row.below-d)<.045,message);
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
console.log('Simple extremum limits align at their TeX baselines and keep the descender of sup');
