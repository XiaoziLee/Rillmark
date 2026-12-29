import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["\\textnormal{if }x>0",33.2152,6.94444,0.39098],
  ["\\text{if }x<0",33.2152,6.94444,0.39098],
  ["\\text{if }y<0",32.76152,6.94444,1.94444],
  ["\\text{if }x>1",33.2152,6.94444,0.39098],
  ["\\text{if }x>a",33.50107,6.94444,0.39098],
  ["\\text{for }x>0",39.3541,6.94444,0.39098],
  ["\\text{when }x>0",50.15965,6.94444,0.39098],
  ["\\text{if }a<b",32.07745,6.94444,0.39098],
  ["\\text{if }x>y",33.47678,6.94444,1.94444],
  ["x>0",24.04851,6.44444,0.39098],
  ["x<0",24.04851,6.44444,0.39098],
];
const source=samples.map(([s])=>'$$'+s+'$$').join('\n\n');
await test(async (page,k,f,q)=>{
  await page.evaluate(text=>loadFile({name:'排版.md',text}),source);
  const measure=async target=>{
    for(const size of [16,24,36,48]){
      const readings=await target.locator('math').evaluateAll(async(ms,px)=>{
        for(const m of ms){
          if(CSS.supports('-moz-appearance:none')){
            m.parentElement.style.whiteSpace='nowrap';
            m.parentElement.style.minWidth='max-content';
          }
          m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
          m.append(document.createElementNS(m.namespaceURI,'mspace'));
        }
        ms[0].getBoundingClientRect();
        await document.fonts.ready;
        const rect=e=>e.getBoundingClientRect();
        // On Gecko an inline <math> and each flat child report the same
        // text line box, even for a lone sign. For these single-row
        // samples use the actual outlines of the loaded face, measured
        // at 1000 units/em, and the displacement of each rendered run.
        const ink=CSS.supports('-moz-appearance:none')&&document.createElement('canvas').getContext('2d');
        return ms.map(m=>{
          const box=rect(m),y=rect(m.lastElementChild).top;
          m.lastElementChild.remove();
          const pt=v=>v/px*10;
          const width=pt(box.width);
          const sign=m.querySelector('.rm-inequality');
          if(ink){
            const bounds=[...m.children].map(e=>{
              // MathML single-letter identifiers use mathematical italic.
              const c=e.textContent;
              const glyph=e.tagName==='mi'&&/^[a-z]$/.test(c)?
                (c==='h'?'ℎ':String.fromCodePoint(0x1d44e+c.charCodeAt(0)-97)):c;
              const style=getComputedStyle(e);
              ink.font='1000px '+style.fontFamily;
              const b=ink.measureText(glyph),scale=pt(parseFloat(style.fontSize))/1000;
              const offset=pt(rect(e).bottom-box.bottom);
              return {e,above:b.actualBoundingBoxAscent*scale-offset,below:b.actualBoundingBoxDescent*scale+offset};
            });
            const depth=-bounds.find(r=>r.e===sign).below;
            return {width,above:Math.max(...bounds.map(r=>r.above)),below:Math.max(...bounds.map(r=>r.below)),
                    depth,sign:sign.textContent};
          }
          const above=pt(y-box.top),below=pt(box.bottom-y);
          const depth=pt(y-rect(sign).bottom);
          return {width,above,below,depth,sign:sign.textContent};
        });
      },size);
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        assert.equal(row.sign,expr.includes('>')?'>':'<',message);
        assert.ok(Math.abs(row.width-w)<.43,message);
        assert.ok(Math.abs(row.above-h)<.25&&Math.abs(row.below-d)<.25,message);
        // Reducing whitespace must never move the painted comparison sign.
        assert.ok(Math.abs(row.depth+.56)<.025,message);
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
console.log('Strict inequality depth and baseline match TeX in conditions and HTML export');
