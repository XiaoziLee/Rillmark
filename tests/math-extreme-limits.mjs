import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} and \the\wd0, \the\ht0, \the\dp0.
// For the glyph origins, ship \box0 and run dvisvgm -n on the DVI.
// Subtract the y of the first <use> (l) from that of the seventh (n)
// and multiply by 72.27/72. For n→∞ this gives 7.94444 pt below lim sup
// and 6 pt below lim inf. The following x_n drops by just 1.49998 pt.
const rows=[
  ["\\limsup_{x\\to0}v",37.48378,6.94444,9.12221],
  ["\\liminf_{x\\to0^-}k",34.90974,6.94444,8],
  ["\\limsup_{n\\to\\infty}y_n",42.62392,6.94444,8.94444],
  ["\\liminf_{x\\to0^+}q",34.2118,6.94444,8],
  ["\\limsup_{n\\to\\infty}z",37.36807,6.94444,8.94444],
  ["\\liminf_{n\\to\\infty}y_n",39.73505,6.94444,7],
  ["\\limsup_{n\\to\\infty}",30.61115,6.94444,8.94444],
  ["\\limsup_{n\\to\\infty}x_n",43.43637,6.94444,8.94444],
  ["\\limsup_{n\\to\\infty}a_n",43.00699,6.94444,8.94444],
  ["\\limsup_{n\\to\\infty}x",37.99304,6.94444,8.94444],
  ["\\limsup_{n\\to\\infty}n",38.28012,6.94444,8.94444],
  ["\\limsup_{k\\to\\infty}x_k",42.91321,6.94444,9.4722],
  ["\\limsup_{i\\to\\infty}x_i",41.32233,6.94444,9.24303],
  ["\\limsup_{j\\to\\infty}x_j",42.2066,6.94444,10.60413],
  ["\\limsup_{x\\to0}x",37.99304,6.94444,9.12221],
  ["\\limsup_{n\\to1}x",37.99304,6.94444,9.12221],
  ["\\limsup_{x\\to\\infty}f(x)",51.7431,7.5,8.94444],
  ["\\limsup_{x\\to 0^+}x",37.99304,6.94444,9.94444],
  ["\\limsup_{x\\to0^-}x",37.99304,6.94444,9.94444],
  ["\\limsup_{y\\to\\infty}y",37.53937,6.94444,10.30554],
  ["\\limsup_{x\\to 2}x^2",42.47917,8.64003,9.12221],
  ["\\limsup_{x\\to0}\\frac{1}{x}",40.39304,13.20952,9.12221],
  ["\\liminf_{n\\to\\infty}",27.72227,6.94444,7],
  ["\\liminf_{n\\to\\infty}x_n",40.5475,6.94444,7],
  ["\\liminf_{n\\to\\infty}a_n",40.11812,6.94444,7],
  ["\\liminf_{n\\to\\infty}x",35.10417,6.94444,7],
  ["\\liminf_{n\\to\\infty}n",35.39125,6.94444,7],
  ["\\liminf_{k\\to\\infty}x_k",40.02434,6.94444,7.52776],
  ["\\liminf_{i\\to\\infty}x_i",38.43346,6.94444,7.29858],
  ["\\liminf_{j\\to\\infty}x_j",39.31773,6.94444,8.65968],
  ["\\liminf_{x\\to0}x",35.10417,6.94444,7.17776],
  ["\\liminf_{n\\to1}x",35.10417,6.94444,7.17776],
  ["\\liminf_{x\\to\\infty}f(x)",48.85423,7.5,7],
  ["\\liminf_{x\\to 0^+}x",35.10417,6.94444,8],
  ["\\liminf_{x\\to0^-}x",35.10417,6.94444,8],
  ["\\liminf_{y\\to\\infty}y",34.6505,6.94444,8.3611],
  ["\\liminf_{x\\to 2}x^2",39.5903,8.64003,7.17776],
  ["\\liminf_{x\\to0}\\frac{1}{x}",37.50417,13.20952,7.17776],
];
const source=rows.map(([tex])=>'$$'+tex+'$$').join('\n\n');
await test(async(page,k,f,q)=>{
  await page.evaluate(text=>loadFile({name:'extreme-limits.md',text}),source);
  const check=async target=>{
    for(const size of [16,24,36,48]){
      const values=await target.locator('math').evaluateAll(async(ms,px)=>{
        const rect=e=>e.getBoundingClientRect(),pt=n=>n*10/px;
        const anchor=m=>m.appendChild(document.createElementNS(m.namespaceURI,'mspace'));
        for(const m of ms){
          m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
          anchor(m);
        }
        ms[0].getBoundingClientRect();await document.fonts.ready;
        return ms.map(m=>{
          const box=rect(m),baseline=rect(m.lastElementChild).top;
          m.lastElementChild.remove();
          const base=m.querySelector('.rm-compound-limit'),label=base.nextElementSibling;
          const marker=anchor(label),drop=pt(rect(marker).top-baseline);
          marker.remove();
          const center=e=>(rect(e).left+rect(e).right)/2;
          return {name:base.textContent,drop,shift:pt(center(base)-center(label)),
            op:pt(rect(base).width),width:pt(box.width),above:pt(baseline-box.top),below:pt(box.bottom-baseline)};
        });
      },size);
      assert.equal(values.length,rows.length);
      values.forEach((v,i)=>{
        const [tex,w,h,d]=rows[i],detail=JSON.stringify({size,tex,w,h,d,v});
        const sup=tex.startsWith('\\limsup');
        assert.equal(v.name,sup?'lim\u2009sup':'lim\u2009inf',detail);
        assert.ok(Math.abs(v.op-(sup?30.61115:27.72227))<.025,detail);
        // TeX adds 1pt below the script, plus 1.3611pt for j or y.
        const drop=d-1-(/_\{[jy]\\to/.test(tex)?1.3611:0);
        const gecko=process.env.RILLMARK_ENGINE==='firefox';
        assert.ok(Math.abs(v.drop-drop)<(gecko ? .22 : .055),detail);
        assert.ok(Math.abs(v.shift)<.035,detail);
        if(!tex.includes('^2')&&!tex.includes('frac')&&!tex.includes('f(x)'))
          assert.ok(Math.abs(v.width-w)<.12,detail);
        if(!gecko){
          assert.ok(Math.abs(v.below-d)<.06,detail);
          if(h===6.94444)assert.ok(Math.abs(v.above-h)<.05,detail);
        }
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
console.log('Upper and lower limits preserve TeX operator widths, baselines and centered approaches in editor and export');
