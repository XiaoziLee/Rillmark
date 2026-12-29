import {test} from './browser.mjs';
import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const source=String.raw`$\sum_{i=1}^n$，$\prod_{k=1}^N$，$\int_0^1$，$\int_{-\infty}^{+\infty}$。`;

// WebKit may omit a zero-height mpadded even though the DOM baseline
// markers are correct. Check actual lower (blue) and upper (red) ink.
async function check(page,root,label){
  await page.evaluate(async root=>{
    const samples=document.querySelectorAll(root+' p math');
    const box=document.createElement('div');box.id='limit-proof';
    box.style.cssText='display:grid;grid-template-columns:repeat(4,220px);grid-template-rows:repeat(3,140px);place-items:center;position:fixed;top:0;left:0;z-index:9999;width:880px;height:420px;background:white;color:black';
    for(const size of [16,32,64]){
      for(const source of samples){
        const m=source.cloneNode(true);
        m.style.fontSize=size+'px';m.style.color='black';
        const op=m.querySelector('munderover,msubsup');
        op.children[1].style.color='blue';
        op.children[2].style.color='red';
        box.append(m);
      }
    }
    document.body.append(box);
    box.getBoundingClientRect();await document.fonts.ready;
  },root);
  const area=page.locator('#limit-proof');
  assert.equal(await area.locator('math').count(),12);
  const png=await area.screenshot({animations:'disabled',scale:'css'});
  if(process.env.RILLMARK_INK_DIR){
    await writeFile(process.env.RILLMARK_INK_DIR+'/limits-'+process.env.RILLMARK_ENGINE+'-'+label+'.png',png);
  }
  const ink=await area.evaluate(async(area,data)=>{
    area.remove();
    const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();
    const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
    const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
    const rgba=ctx.getImageData(0,0,c.width,c.height).data;
    return Array.from({length:12},(_,i)=>{
      const lower=[],upper=[],left=i%4*220,top=Math.floor(i/4)*140;
      for(let y=top;y<top+140;y++)for(let x=left;x<left+220;x++){
        const n=4*(y*c.width+x),r=rgba[n],b=rgba[n+2];
        if(b>r+95)lower.push(y);
        if(r>b+95)upper.push(y);
      }
      const height=ys=>ys.length ? ys.at(-1)-ys[0]+1 : 0;
      return [height(lower),height(upper),lower[0]-upper.at(-1)];
    });
  },png.toString('base64'));
  if(process.env.RILLMARK_MATH_METRICS)console.log(label,JSON.stringify(ink));
  for(const [i,[lower,upper,gap]] of ink.entries()){
    const size=[16,32,64][Math.floor(i/4)],why=label+' #'+i+' '+JSON.stringify(ink[i]);
    assert.ok(lower>=.20*size&&upper>=.20*size&&gap>0,why);
  }
}

await test(async(p,k,f,q)=>{
  await p.evaluate(text=>{state.inline=true;loadFile({name:'上下限.md',text})},source);
  await check(p,'#paper','reader');
  assert.equal(await p.evaluate(()=>serialized()),source);
  const saved=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await saved).path(),'utf8');
  const copy=await p.context().browser().newPage();
  try{await copy.setContent(html);await check(copy,'article','export')}finally{await copy.close()}
});
console.log('Inline sums, products and integrals paint both limits at three sizes in the reader and styled export');
