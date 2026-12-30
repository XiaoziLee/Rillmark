import {test} from './browser.mjs';
import assert from 'node:assert/strict';

// Measure the painted glyphs independently of the mpadded box metrics.
// Hide only ink, keeping the same layout in the two monochrome passes.
const pairs=['df','dj','dY','dZ','d^2y','df_i','dx^2','d^2f',
  '\\partial f','\\partial^2x','\\mathrm{d}x','\\Delta\\theta',
  '\\partial x\\partial y','\\partial t\\partial z','2\\pi r','abc','a_i b_j c_k','2\\pi r h'];
const rows=Array.from({length:pairs.length/2},(_,i)=>
  '$\\frac{'+pairs[i*2]+'}{'+pairs[i*2+1]+'}$');
await test(async(p,k,f,q)=>{
  await p.evaluate(async text=>{
    state.inline=true;loadFile({name:'Differentials.md',text});
    const grid=document.createElement('div');grid.id='factor-ink';
    grid.style.cssText='display:grid;grid-template-columns:repeat(3,308px);grid-auto-rows:234px;place-items:center;position:fixed;top:0;left:0;z-index:9999;background:white';
    for(const eq of paper.querySelectorAll('math')){
      const m=eq.cloneNode(true);
      m.style.cssText='font-size:112px;color:transparent;overflow:visible;margin:0';
      grid.append(m);
    }
    document.body.append(grid);
    grid.getBoundingClientRect();await document.fonts.ready;
  },rows.join('\n\n'));
  const grid=q('#factor-ink');
  assert.equal(await grid.locator('.rm-frac-product').count(),pairs.length);
  const frames=[];
  const counts=await grid.locator('.rm-frac-product').evaluateAll(rows=>rows.map(row=>row.children.length));
  assert.deepEqual(counts,[...Array(12).fill(2),4,4,3,3,3,4]);
  for(let side=0;side<Math.max(...counts);side++){
    await grid.evaluate((grid,side)=>{
      for(const row of grid.querySelectorAll('.rm-frac-product')){
        for(const [i,child] of [...row.children].entries())child.style.color=i===side?'black':'transparent';
      }
    },side);
    frames.push((await grid.screenshot({animations:'disabled',scale:'css'})).toString('base64'));
  }
  const results=await grid.evaluate(async(grid,frames)=>{
    const data=await Promise.all(frames.map(async frame=>{
      const img=new Image();
      img.src='data:image/png;base64,'+frame;await img.decode();
      const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
      const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
      return ctx.getImageData(0,0,c.width,c.height);
    }));
    const box=grid.getBoundingClientRect();
    return [...grid.querySelectorAll('.rm-frac-product')].flatMap((row,i)=>Array.from({length:row.children.length-1},(_,j)=>{
      const r=row.getBoundingClientRect();
      let shared=0,min=Infinity;
      for(let y=Math.ceil(r.top-box.top);y<r.bottom-box.top;y++){
        let right=-Infinity,left=Infinity;
        for(let x=Math.max(0,Math.floor(r.left-box.left)-4);x<r.right-box.left+4;x++){
          const at=4*(y*data[0].width+x);
          if(data[j].data[at]<128)right=x;
          if(data[j+1].data[at]<128)left=Math.min(x,left);
        }
        if(Number.isFinite(right)&&Number.isFinite(left)){
          shared++;min=Math.min(min,left-right-1);
        }
      }
      return {i,j,shared,min};
    }));
  },frames);
  for(const {i,j,shared,min} of results){
    assert.ok(shared>=8&&min>=1,JSON.stringify({product:pairs[i],index:j,shared,min}));
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Minimum gap at 112px',results.map(r=>r.min));
},{width:960,height:760});
console.log('Fraction factors retain a visible ink gap across differential kerns, scripts and angle symbols');
