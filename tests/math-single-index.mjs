import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath, amssymb.
// \setbox0=\hbox{$\displaystyle ...$} and \the\wd0, \the\ht0, \the\dp0.
// To verify the actual drop, output \box0, run dvisvgm -n and compare
// the y coordinates of <use> for x and n. From x_n in a 10pt article:
// (64.259013 - 62.764633) * 72.27/72 = 1.49998 pt.
const samples=[
  ["x_n",11.1586,4.30554,1.49998],
  ["x_i",9.04456,4.30554,1.49998],
  ["x_j",9.92883,4.30554,2.86108],
  ["x_k",10.63544,4.30554,1.49998],
  ["x_f",10.89935,4.30554,2.86108],
  ["x_a",10.55292,4.30554,1.49998],
  ["x_b",9.73193,4.30554,1.49998],
  ["x_d",10.37814,4.30554,1.49998],
  ["x_g",10.36772,4.30554,2.86108],
  ["x_0",10.2014,4.30554,1.49998],
  ["x_1",10.2014,4.30554,1.49998],
  ["x_9",10.2014,4.30554,1.49998],
  ["x_y",10.52202,4.30554,2.86108],
  ["x_m",13.31139,4.30554,1.49998],
  ["x_v",10.46646,4.30554,1.49998],
  ["a_n",10.72922,4.30554,1.49998],
  ["b_n",9.73499,6.94444,1.49998],
  ["f_n",10.33919,6.94444,1.94444],
  ["g_n",10.21301,4.30554,1.94444],
  ["h_n",11.20491,6.94444,1.49998],
  ["i_n",8.88846,6.59525,1.49998],
  ["j_n",9.56139,6.59525,1.94444],
  ["k_n",10.64937,6.94444,1.49998],
  ["q_n",9.90746,4.30554,1.94444],
  ["p_n",10.47458,4.30554,1.94444],
  ["t_n",9.05444,6.15079,1.49998],
  ["v_n",10.29056,4.30554,1.49998],
  ["y_n",10.34615,4.30554,1.94444],
  ["z_n",10.09383,4.30554,1.49998],
  ["T_n",11.28708,6.83331,1.49998],
  ["Y_n",11.24889,6.83331,1.49998],
  ["Q_n",13.34888,6.83331,1.94444],
  ["P_n",11.86346,6.83331,1.49998],
  ["B_n",13.02841,6.83331,1.49998],
  ["f_j",9.10942,6.94444,2.86108],
  ["v_k",9.7674,4.30554,1.49998],
  ["A_0",11.98615,6.83331,1.49998],
  ["T_k",10.76392,6.83331,1.49998],
  ["P_i",9.74942,6.83331,1.49998],
  ["y_1",9.38895,4.30554,1.94444],
  ["u_i",9.05386,4.30554,1.49998],
  ["n_2",10.48848,4.30554,1.49998],
  ["y_j",9.11638,4.30554,2.86108],
  ["f_i",8.22514,6.94444,1.94444],
  ["x_n + y_n = z_n",57.15393,5.83333,1.94444],
  ["a_n + b_n",32.68634,6.94444,1.49998],
];
const source=samples.map(([tex])=>'$$'+tex+'$$').join('\n\n');
await test(async(page,k,f,q)=>{
  await page.evaluate(text=>loadFile({name:'sequences.md',text}),source);
  const check=async target=>{
    for(const size of [16,24,36,48]){
      const measurements=await target.locator('math').evaluateAll(async(ms,px)=>{
        const anchor=m=>m.appendChild(document.createElementNS(m.namespaceURI,'mspace'));
        const rect=e=>e.getBoundingClientRect(),pt=n=>n*10/px;
        for(const m of ms){
          m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
          anchor(m);
        }
        ms[0].getBoundingClientRect();await document.fonts.ready;
        return ms.map(m=>{
          const b=rect(m),y=rect(m.lastElementChild).top;
          const terms=[...m.querySelectorAll('.rm-single-index > msub')].map(term=>{
            const [base,sub]=term.children;
            const marker=anchor(sub),drop=pt(rect(marker).top-y);
            marker.remove();
            return {
              token:base.textContent+'_'+sub.textContent,drop,
              offset:pt(rect(sub.firstElementChild).left-rect(base).right),
              advance:pt(rect(sub.firstElementChild).width),
              scale:parseFloat(getComputedStyle(sub.firstElementChild).fontSize)/px,
            };
          });
          m.lastElementChild.remove();
          return {width:pt(b.width),above:pt(y-b.top),below:pt(b.bottom-y),terms};
        });
      },size);
      assert.equal(measurements.length,samples.length);
      measurements.forEach((row,i)=>{
        const [tex,w,h,d]=samples[i];
        const info=JSON.stringify({tex,size,w,h,d,row});
        assert.deepEqual(row.terms.map(t=>t.token),tex.match(/[A-Za-z]_[a-z0-9]/g),info);
        assert.ok(Math.abs(row.width-w)<.12,info);
        const gecko=process.env.RILLMARK_ENGINE==='firefox';
        for(const {token,drop,offset,advance,scale} of row.terms){
          assert.ok(Math.abs(drop-1.5)<(gecko ? .035 : .34),info);
          assert.ok(Math.abs(offset)<.075,info);
          assert.ok(Math.abs(scale-(gecko ? .7 : .755))<.01,info);
          // Gecko already has the optical 7pt glyph advances. Verify
          // the actual mark and the extra 0.5pt of TeX script space.
          if(gecko&&token.endsWith('_n'))assert.ok(Math.abs(advance-4.94333)<.025,info);
          if(gecko&&/[0-9]$/.test(token))assert.ok(Math.abs(advance-3.98613)<.025,info);
        }
        // Gecko returns a font line for inline math regardless of the
        // glyphs. The script baseline and x position above are independent.
        if(!gecko){
          assert.ok(Math.abs(row.above-h)<.32&&Math.abs(row.below-d)<.09,info);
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
console.log('Single sequence indices retain TeX baselines, script spacing and original letters in editor and export');
