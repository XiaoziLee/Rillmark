import {waveMetrics} from './support/wave-metrics.mjs';
import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["\\widetilde{xy}",10.97687,7.5,1.94444],
  ["\\widetilde{abc}",13.9051,10.1389,0],
  ["\\widetilde{uv}",10.93059,7.5,0],
  ["\\widetilde{ijk}",13.65646,10.1389,1.94444],
  ["\\widetilde{ii}",6.89026,9.51193,0],
  ["\\widetilde{zz}",10.1806,7.5,0],
  ["\\widetilde{zy}",10.3519,7.5,1.94444],
  ["\\widetilde{yz}",10.3519,7.5,1.94444],
  ["\\widetilde{yx}",10.97687,7.5,1.94444],
  ["\\widetilde{ll}",6.36115,9.86113,0],
  ["\\widetilde{pq}",9.85416,7.22223,1.94444],
  ["\\widetilde{rs}",9.47687,7.22223,0],
  ["\\widetilde{st}",8.29861,9.06747,0],
  ["\\widetilde{wx}",13.14352,7.5,0],
  ["\\widetilde{xyzw}",23.49542,8.99998,1.94444],
  ["\\widetilde{xx}",11.43054,7.5,0],
  ["\\widetilde{zzz}",15.2709,7.5,0],
  ["\\widetilde{pqr}",14.64352,7.5,1.94444],
  ["\\widetilde{rst}",13.08798,9.34525,0],
  ["\\widetilde{abcde}",23.76624,11.31479,0],
  ["\\widetilde{abcdefgh}",40.62854,11.31479,1.94444],
  ["\\widetilde{mm}",17.56027,7.5,0],
  ["\\widetilde{mmm}",26.34041,8.99998,0],
  ["\\widetilde{ww}",14.8565,7.5,0],
  ["\\widetilde{wxy}",18.40512,7.5,1.94444],
  ["\\widetilde{fg}",11.10072,10.1389,1.94444],
  ["\\widetilde{kl}",8.70142,9.86113,0],
  ["\\widetilde{kk}",11.04169,10.1389,0],
  ["\\widetilde{ghi}",14.33517,10.1389,1.94444],
  ["\\widetilde{qq}",9.64581,7.22223,1.94444],
  ["\\widetilde{xyx}",16.69214,7.5,1.94444],
  ["\\widetilde{aaaa}",21.14355,8.25005,0],
  ["\\widetilde{ff}",11.94452,10.1389,1.94444],
  ["\\widetilde{jj}",9.38098,9.51193,1.94444],
  ["\\widetilde{nn}",12.0047,7.5,0],
  ["\\widetilde{hh}",11.52316,10.1389,0],
];
const source=samples.map(([s])=>'$$'+s+'$$').join('\n\n');
await test(async (page,k,f,q)=>{
  await page.evaluate(text=>loadFile({name:'排版.md',text}),source);
  // Count red pixels in each column. Width and height alone miss a
  // broken curve when the CSS border rounds down to an integer pixel.
  async function continuousInk(target) {
    const m=target.locator('math').nth(1);
    await m.evaluate(m=>{
      m.style.cssText='font-size:24px;color:black;background-color:white;margin:.45em';
      m.querySelector('.rm-wave').style.color='rgb(220,0,0)';
    });
    const shot=await m.screenshot({animations:'disabled',scale:'css'});
    const columns=await m.evaluate(async (_,data)=>{
      const image=new Image();
      image.src='data:image/png;base64,'+data;await image.decode();
      const canvas=document.createElement('canvas');
      canvas.width=image.width;canvas.height=image.height;
      const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
      const rgba=ctx.getImageData(0,0,image.width,image.height).data;
      const result=[];
      for(let x=0;x<image.width;x++){
        for(let y=0;y<image.height;y++){
          const p=4*(y*image.width+x);
          if(rgba[p]-rgba[p+1]>12){result.push(x);break;}
        }
      }
      return result;
    },shot.toString('base64'));
    assert.ok(columns.length>=22&&columns.at(-1)-columns[0]+1===columns.length,JSON.stringify(columns));
  }
  const measure=async target=>{
    for(const size of [16,24,36,48]){
      const readings=await waveMetrics(target,size,true);
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        // TeX advances are not the same as the visible glyph widths. The
        // 18.89pt ink only appears when the nucleus is at least 20pt wide.
        const ink=w<10?5.55:w<14.44?10:w<20?14.44:w<23.33?18.89:23.33;
        const rise=w<10?1.14:w<20?1.27:w<23.33?1.91:2.21;
        assert.ok(Math.abs(row.width-w)<.1&&Math.abs(row.above-h)<.78&&Math.abs(row.below-d)<.6,message);
        assert.ok(Math.abs(row.ink-ink)<.04&&Math.abs(row.rise-rise)<.04,message);
        // Gecko snaps the painted top edge to the nearest CSS pixel
        // before scaling the screenshot. Compare at that resolution.
        const topPrecision=process.env.RILLMARK_ENGINE==='firefox'?Math.max(.16,5/size):.16;
        assert.ok(Math.abs(row.offset)<.04&&Math.abs(row.top)<topPrecision&&row.gap>.65,message);
      });
    }
    await continuousInk(target);
  };
  await measure(q('#paper'));
  const download=page.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await download).path(),'utf8');
  const copy=await page.context().browser().newPage();
  try{await copy.setContent(html);await measure(copy);}finally{await copy.close();}
  assert.equal(await page.evaluate(()=>state.text),source);
});
console.log('Lowercase tildes use five TeX optical sizes with continuous ink in preview and offline HTML');
