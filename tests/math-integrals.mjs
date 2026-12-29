import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["\\iint_D f(x,y)\\,\\mathrm{d}x\\,\\mathrm{d}y",75.73534,13.61122,9.11122],
  ["\\iint",16.66678,13.61122,8.61124],
  ["\\iint_D",19.4761,13.61122,9.11122],
  ["\\iint_A f(x,y)\\,dx\\,dy",74.29407,13.61122,9.11122],
  ["\\iint_{\\Omega}\\mathrm{d}S",32.3612,13.61122,9.11122],
  ["\\iint_D \\frac{1}{xy}dx\\,dy",57.57281,13.61122,9.11122],
  ["\\iint_D^B f(x,y)dx\\,dy",77.44096,15.92236,9.11122],
  ["\\iint_0^1 xy\\,dx\\,dy",58.51625,15.65013,9.11122],
  ["\\iiint",23.33354,13.61122,8.61124],
  ["\\iiint_D",26.14287,13.61122,9.11122],
  ["\\iiint_{\\Omega}f(x,y,z)\\,dx\\,dy\\,dz",102.15178,13.61122,9.11122],
  ["\\iiiint",30.0003,13.61122,8.61124],
  ["\\iint_D (x+y)\\,dx\\,dy",75.17276,13.61122,9.11122],
  ["\\iint_D dx\\,dy",44.19595,13.61122,9.11122],
  ["\\iint_D x^2\\,dx\\,dy",56.06398,13.61122,9.11122],
  ["\\iint_R f\\,dA",40.79282,13.61122,9.11122],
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
          const row=m.querySelector('.rm-integral');
          const signs=[...row.children].map(e=>pt(rect(e).left-rect(row).left));
          return {width,above,below,signs,label:row.getAttribute('aria-label')};
        });
      },size);
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        const count=expr.match(/i+/)[0].length;
        assert.equal(row.label,'∬∭⨌'[count-2],message);
        assert.equal(row.signs.length,count,message);
        row.signs.forEach((x,j)=>assert.ok(Math.abs(x-20*j/3)<.05,message));
        assert.ok(Math.abs(row.width-w)/w<.035,message);
        assert.ok(Math.abs(row.above-h)<.35 && Math.abs(row.below-d)<.35,message);
        assert.ok(Math.abs(row.above+row.below-h-d)<.45,message);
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
console.log('AMS integral stroke interval, side limits and exported MathML OK');
