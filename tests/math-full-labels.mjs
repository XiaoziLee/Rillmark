import {test} from './browser.mjs';
import {geckoInk} from './support/math-ink.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["x_{\\mbox{max}}+x_{\\textnormal{max}}",58.02087,5.83333,1.49998],
  ["x_{\\mbox{max}}",24.82645,4.30554,1.49998],
  ["x_{\\mbox{avg}}",21.21532,4.30554,3.44443],
  ["x_{\\mbox{min}}",22.88199,4.30554,3.23416],
  ["x_{\\mbox{in}}",14.54863,4.30554,3.23416],
  ["x_{\\mbox{out}}",20.65976,4.30554,2.70636],
  ["x_{\\mbox{sum}}",24.04865,4.30554,1.49998],
  ["x_{\\mbox{x}}",11.49307,4.30554,1.49998],
  ["x_{\\mbox{p}}",11.77084,4.30554,3.44443],
  ["x_{\\mbox{g}}",11.21529,4.30554,3.44443],
  ["x_{\\mbox{peak}}",26.77089,4.30554,5.44446],
  ["x_{\\mbox{right}}",27.07643,4.30554,5.44446],
  ["x_{\\mbox{total}}",26.77089,4.30554,3.50002],
  ["x_{\\mbox{left}}",20.38197,4.30554,3.50002],
  ["x_{\\mbox{air}}",17.90974,4.30554,3.23416],
  ["x_{\\mbox{old}}",19.54865,4.30554,3.50002],
  ["x_{\\mbox{new}}",23.43752,4.30554,1.49998],
  ["x_{\\mbox{eff}}",16.49307,4.30554,3.50002],
  ["x_{\\mbox{ref}}",17.63196,4.30554,3.50002],
  ["x_{\\mbox{rms}}",22.40974,4.30554,1.49998],
  ["R_{\\mbox{eq}}",17.81512,6.83331,3.44443],
  ["T_{\\mbox{max}}",24.95493,6.83331,1.49998],
  ["a_{\\mbox{ext}}",19.39703,4.30554,2.70636],
  ["x_{\\mbox{max}}+y",42.31018,5.83333,1.94444],
  ["x_{\\mbox{average}}",38.7431,4.30554,3.44443],
  ["x_{\\mbox{avail}}",26.21533,4.30554,3.50002],
  ["x_{\\mbox{value}}",28.71533,4.30554,3.50002],
  ["x_{\\mbox{save}}",24.3264,4.30554,1.49998],
  ["x_{\\mbox{nav}}",21.77087,4.30554,1.49998],
  ["x_{\\mbox{kernel}}",32.3542,4.30554,3.50002],
  ["x_{\\mbox{effect}}",29.27086,4.30554,3.50002],
  ["x_{\\mbox{boost}}",30.15979,4.30554,3.50002],
  ["x_{\\mbox{center}}",32.63196,4.30554,2.70636],
  ["x_{\\mbox{speed}}",30.43753,4.30554,5.44446],
];
const source=samples.map(([s])=>'$$'+s+'$$').join('\n\n');
await test(async (page,k,f,q)=>{
  await page.evaluate(text=>loadFile({name:'排版.md',text}),source);
  const measure=async target=>{
    for(const size of [16,18,24,36,48]){
      const ink=await geckoInk(target,size,192);
      const readings=await target.locator('math').evaluateAll(async(ms,{px,ink})=>{
        for(const m of ms){
          m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
          m.append(document.createElementNS(m.namespaceURI,'mspace'));
        }
        ms[0].getBoundingClientRect();
        await document.fonts.ready;
        const rect=e=>e.getBoundingClientRect();
        return ms.map((m,i)=>{
          const box=rect(m),y=rect(m.lastElementChild).top;
          m.lastElementChild.remove();
          const pt=v=>v/px*10;
          const width=pt(box.width);
          const above=ink[i]?.above??pt(y-box.top),below=ink[i]?.below??pt(box.bottom-y);
          const text=m.querySelector('mrow[scriptlevel="0"] > mtext');
          return {width,above,below,label:text.textContent,font:parseFloat(getComputedStyle(text).fontSize)};
        });
      },{px:size,ink});
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        assert.equal(row.font,size,message);
        assert.equal(row.label,expr.match(/\\mbox\{(\w+)\}/)[1],message);
        assert.ok(Math.abs(row.width-w)<.46,message);
        // Full-sized Roman labels with pairs such as av, va, pe and oo
        // retain the advance of the whole TeX word, including ligatures.
        if(/^(avg|average|avail|value|save|nav|kernel|peak|effect|boost|center|speed)$/.test(row.label))
          assert.ok(Math.abs(row.width-w)<.16,message);
        assert.ok(Math.abs(row.above-h)*size/10<1.12,message);
        if(h===4.30554&&process.env.RILLMARK_ENGINE!=='firefox')
          assert.ok(Math.abs(row.above-h)*size/10<.52,message);
        assert.ok(Math.abs(row.below-d)*size/10<1.55,message);
      });
      const depthError=readings.reduce((total,row,i)=>total+Math.abs(row.below-samples[i][3]),0)/samples.length;
      assert.ok(depthError<.33,JSON.stringify({size,depthError,readings}));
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
console.log('Roman mbox labels respect ascenders and descenders without shrinking, in editor and offline HTML');
