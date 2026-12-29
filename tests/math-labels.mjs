import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["x_{\\textnormal{avg}}",18.17366,4.30554,2.86108],
  ["x_{\\text{avg}}",18.17366,4.30554,2.86108],
  ["x_{\\text{max}}",20.97229,4.30554,1.49998],
  ["x_{\\text{min}}",19.46533,4.30554,1.49998],
  ["x_{\\text{in}}",12.89586,4.30554,1.49998],
  ["x_{\\text{out}}",17.7431,4.30554,1.49998],
  ["x_{\\text{eff}}",14.51392,4.30554,1.49998],
  ["x_{\\text{mean}}",24.74313,4.30554,1.49998],
  ["x_{\\text{total}}",22.70146,4.30554,1.49998],
  ["x_{\\text{sum}}",20.3695,4.30554,1.49998],
  ["x_{\\text{ref}}",15.37505,4.30554,1.49998],
  ["x_{\\text{old}}",16.88199,4.30554,1.49998],
  ["x_{\\text{new}}",19.89589,4.30554,1.49998],
  ["x_{\\text{peak}}",22.59035,4.30554,2.86108],
  ["x_{\\text{rms}}",19.07784,4.30554,1.49998],
  ["x_{\\text{start}}",22.74452,4.30554,1.49998],
  ["x_{\\text{end}}",18.60422,4.30554,1.49998],
  ["x_{\\text{left}}",17.63895,4.30554,1.49998],
  ["x_{\\text{right}}",22.91673,4.30554,2.86108],
  ["x_{\\text{a}}",10.2014,4.30554,1.49998],
  ["x_{\\text{g}}",10.2014,4.30554,2.86108],
  ["x_{\\text{x}}",10.41669,4.30554,1.49998],
  ["R_{\\text{eq}}",15.84985,6.83331,2.86108],
  ["T_{\\text{max}}",21.10077,6.83331,1.49998],
  ["P_{\\text{atm}}",20.60075,6.83331,1.49998],
  ["v_{\\text{avg}}",17.30562,4.30554,2.86108],
  ["a_{\\text{mean}}",24.31375,4.30554,1.49998],
  ["a_{\\text{ext}}",16.6679,4.30554,1.49998],
  ["a_{\\text{int}}",15.3762,4.30554,1.49998],
  ["x_{\\text{bad}}",19.03477,4.30554,1.49998],
  ["x_{\\text{final}}",21.40977,4.30554,1.49998],
  ["x_{\\text{init}}",18.28477,4.30554,1.49998],
  ["x_{\\text{true}}",20.43756,4.30554,1.49998],
  ["x_{\\text{false}}",21.66814,4.30554,1.49998],
];
const source=samples.map(([s])=>'$$'+s+'$$').join('\n\n');
await test(async (page,k,f,q)=>{
  await page.evaluate(text=>loadFile({name:'排版.md',text}),source);
  const measure=async target=>{
    for(const size of [16,18,24,36,48]){
      const readings=await target.locator('math').evaluateAll(async(ms,px)=>{
        for(const m of ms){
          m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
        }
        ms[0].getBoundingClientRect();
        await document.fonts.ready;
        const rect=e=>e.getBoundingClientRect();
        return ms.map(m=>{
          const box=rect(m);
          const pt=v=>v/px*10;
          const width=pt(box.width);
          const label=m.querySelector('.rm-label > mtext');
          const ratio=parseFloat(getComputedStyle(label).fontSize)/px;
          const low=!!m.querySelector('mpadded.rm-script-low > msub');
          const sample=document.createElementNS(m.namespaceURI,'mspace');
          m.append(sample);
          const above=pt(rect(sample).top-rect(m).top);
          sample.remove();
          return {width,above,low,ratio,text:label.textContent};
        });
      },size);
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        assert.equal(row.text,expr.split('{').at(-1).split('}')[0],message);
        assert.ok(Math.abs(row.ratio-.7)<.005,message);
        assert.ok(Math.abs(row.width-w)<.43,message);
        assert.equal(row.low,/^[xva]/.test(expr),message);
        if(row.low&&process.env.RILLMARK_ENGINE!=='firefox')
          assert.ok(Math.abs(row.above-h)*size/10<.52,message);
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
console.log('Optical widths of text labels in direct display subscripts and offline export OK');
