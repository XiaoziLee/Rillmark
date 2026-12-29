import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

// TeX Live 2026 article 10pt, mathtools. Each row stores the body,
// \ht0+\dp0 (bare and fenced), baseline skip and six widths, in pt.
// \setbox0=\hbox{$\textstyle\begin{psmallmatrix}a&b\\c&d\end{psmallmatrix}$}
// \typeout{\the\wd0,\the\ht0,\the\dp0}
const samples=[
  ["ab/cd",11.2222,6.3611,12.0001,[14.6107,23.7774,22.9441,26.2774,21.2774,25.7219]],
  ["xy/yx",10.375,6,10.375,[15.1797,22.9575,20.7352,25.1797,20.7352,25.1797]],
  ["fg/jf",13.9444,7.7222,18.0002,[15.4784,27.4228,24.9228,28.8117,22.145,26.5895]],
  ["AB/CD",11.0667,6.2833,11.0667,[19.09,26.8678,24.6455,29.09,24.6455,29.09]],
  ["pq/rs",9.0139,6,10,[14.1489,21.9267,19.7045,24.1489,19.7045,24.1489]],
  ["ab/xy",12.2222,6,12.2222,[14.9517,24.1184,23.285,26.6184,21.6183,26.0628]],
  ["ij/kl",12.3541,7.7222,12.3541,[14.2439,23.4106,22.5773,25.9106,20.9106,25.3551]],
  ["x0/1y",11.8833,6.0111,12.0001,[14.9517,24.1184,23.285,26.6184,21.6183,26.0628]],
  ["a1/b2",10.8722,6.3611,10.8722,[14.434,22.2118,19.9896,24.434,19.9896,24.434]],
  ["xy/ab",10.7361,7.7222,10.7361,[14.9517,22.7295,20.5072,24.9517,20.5072,24.9517]],
  ["ad/ca",10.8611,6,10.8611,[14.7855,22.5633,20.3411,24.7855,20.3411,24.7855]],
  ["abcd/abxy",12.5833,6.3611,12.5833,[28.3599,37.5266,36.6932,40.0266,35.0265,39.471]]
];
const kinds=['','p','b','B','v','V'];
const md=samples.flatMap(([body])=>kinds.map(kind=>{
  const env=kind+'smallmatrix';
  const cells=body.split('/').map(row=>[...row].join('&')).join('\\\\');
  return '文中 $\\begin{'+env+'}'+cells+'\\end{'+env+'}$。';
})).join('\n\n');

async function measure(root,px){
  const all=await root.locator('p math').evaluateAll(async(ms,px)=>{
    const rect=node=>node.getBoundingClientRect();
    for(const m of ms){m.style.fontSize=px+'px';m.parentElement.style.whiteSpace='nowrap'}
    rect(ms[0]);await document.fonts.ready;
    const pt=x=>+(x/px*10).toFixed(4);
    const baseline=cell=>rect(cell).bottom-parseFloat(cell.getAttribute('depth'))*parseFloat(getComputedStyle(cell).fontSize);
    return ms.map(m=>{
      const grid=m.querySelector('.rm-small-letters > mtable'),t=rect(grid),r=rect(m.firstElementChild);
      const [a,b]=[...grid.querySelectorAll('mtr > mtd:first-child > mpadded')].map(baseline);
      return [r.width,t.height,b-a,r.height].map(pt);
    });
  },px);
  assert.equal(all.length,samples.length*kinds.length);
  const peak=[0,0,0,0];
  for(const [i,read] of all.entries()){
    const k=i%kinds.length,[body,total,gap,fenced,widths]=samples[Math.floor(i/kinds.length)];
    const expected=[widths[k],total,gap,k===0?total:fenced];
    const error=expected.map((v,j)=>Math.abs(read[j]-v));
    error.forEach((v,j)=>peak[j]=Math.max(peak[j],v));
    const why=px+' '+body+' '+kinds[k]+' '+JSON.stringify({read,expected});
    assert.ok(error[0]<.2,why);
    assert.ok(error[1]<.1,why);
    assert.ok(error[2]<.1,why);
    assert.ok(error[3]<1,why);
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log(px,'max errors',peak.map(x=>+x.toFixed(4)));
}

// Isolate six formulas without changing their MathML. Compare actual
// strokes, including the ascenders and descenders in the tall f,g,j grid.
async function strokes(page){
  const chosen=[1,4,7,10,13,16];
  await page.evaluate(chosen=>{
    const src=document.querySelectorAll('#paper p math');
    const box=document.createElement('div');box.id='compact-proof';
    box.style.cssText='display:grid;grid-template-columns:repeat(3,260px);grid-template-rows:repeat(2,170px);align-items:center;justify-items:center;position:fixed;top:0;left:0;z-index:999;background:white;color:black';
    for(const i of chosen){
      const m=src[i].cloneNode(true);m.style.fontSize='64px';
      for(const op of m.querySelectorAll('mo'))op.style.color='red';
      for(const mi of m.querySelectorAll('mi'))mi.style.color='blue';
      box.append(m);
    }
    document.body.append(box);
  },chosen);
  const area=page.locator('#compact-proof');
  const png=await area.screenshot({animations:'disabled',scale:'css'});
  const ink=await area.evaluate(async(el,src)=>{
    el.remove();
    const image=new Image();image.src='data:image/png;base64,'+src;await image.decode();
    const c=document.createElement('canvas');c.width=image.width;c.height=image.height;
    const ctx=c.getContext('2d');ctx.drawImage(image,0,0);
    const pixels=ctx.getImageData(0,0,c.width,c.height).data;
    return Array.from({length:6},(_,i)=>{
      const red=[],blue=[],x0=i%3*260,y0=Math.floor(i/3)*170;
      for(let y=y0;y<y0+170;y++)for(let x=x0;x<x0+260;x++){
        const n=4*(y*c.width+x),r=pixels[n],b=pixels[n+2];
        if(r>b+127)red.push(y);if(b>r+127)blue.push(y);
      }
      const height=rows=>rows.at(-1)-rows[0]+1,center=rows=>(rows[0]+rows.at(-1))/2;
      return [height(red),height(blue),center(blue)-center(red)];
    });
  },png.toString('base64'));
  if(process.env.RILLMARK_MATH_METRICS)console.log('Fence and letter pixels',JSON.stringify(ink));
  for(const [i,[red,blue,offset]] of ink.entries()){
    const row=Math.floor(i/2),why=chosen[i]+' '+JSON.stringify(ink[i]);
    assert.ok(Math.abs(red-[1.2,1,1.8][row]*64)<3,why);
    assert.ok(Math.abs(blue-samples[row][1]*6.4)<3,why);
    assert.ok(Math.abs(offset)<3,why);
  }
}

await test(async(p,k,f,q)=>{
  await p.evaluate(text=>{state.inline=true;loadFile({name:'字母矩阵.md',text})},md);
  for(const px of [16,24,32,48])await measure(q('#paper'),px);
  await strokes(p);
  assert.equal(await p.evaluate(()=>serialized()),md);
  const saved=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await saved).path(),'utf8');
  const copy=await p.context().browser().newPage();
  try{await copy.setContent(html);await measure(copy.locator('article'),32)}finally{await copy.close()}
});
console.log('Two-row Latin and mixed grids retain TeX ascender and descender clearances across 72 letter and fence combinations');
