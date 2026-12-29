import {test} from './browser.mjs';
import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const content=['\\smash{T}','\\smash[t]{T}','\\smash[b]{g}','\\mathclap{O}','\\mathllap{O}','\\mathrlap{O}'];
const text=['$','$$'].flatMap(delim=>content.map(expr=>delim+'X\\quad '+expr+'\\quad Y'+delim)).join('\n\n');

async function verify(page,root,kind){
  const boxes=await page.evaluate(async root=>{
    const samples=[...document.querySelectorAll(root+' math')];
    const proof=document.createElement('div');proof.id='overlap-proof';
    proof.style.cssText='display:grid;grid-template-columns:repeat(6,170px);grid-template-rows:repeat(4,120px);place-items:center;position:fixed;left:0;top:0;width:1020px;height:480px;z-index:9999;background:white;color:black';
    const pads=[];
    for(const px of [20,36])for(const sample of samples){
      const m=sample.cloneNode(true);
      m.style.fontSize=px+'px';m.style.color='black';
      const pad=m.querySelector('mpadded');
      pad.style.color='red';pads.push(pad);
      proof.append(m);
    }
    document.body.append(proof);
    proof.getBoundingClientRect();await document.fonts.ready;
    await Promise.all(document.getAnimations().filter(a=>a.animationName==='rm-overlap-bounds').map(a=>a.finished));
    return pads.map(pad=>{
      const r=pad.getBoundingClientRect();
      return [r.width,r.height];
    });
  },root);
  assert.equal(boxes.length,24);
  const proof=page.locator('#overlap-proof');
  const png=await proof.screenshot({scale:'css',animations:'disabled'});
  if(process.env.RILLMARK_INK_DIR){
    await writeFile(process.env.RILLMARK_INK_DIR+'/overlap-'+process.env.RILLMARK_ENGINE+'-'+kind+'.png',png);
  }
  const ink=await proof.evaluate(async(el,data)=>{
    el.remove();
    const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();
    const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
    const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
    const rgba=ctx.getImageData(0,0,c.width,c.height).data;
    return Array.from({length:24},(_,i)=>{
      const left=i%6*170,top=Math.floor(i/6)*120,rows=[];
      for(let y=top;y<top+120;y++){
        for(let x=left;x<left+170;x++){
          const n=4*(y*c.width+x);
          if(rgba[n]>rgba[n+2]+95){rows.push(y);break}
        }
      }
      return rows.length ? rows.at(-1)-rows[0]+1 : 0;
    });
  },png.toString('base64'));
  if(process.env.RILLMARK_MATH_METRICS)console.log(kind,ink);
  for(const [i,paint] of ink.entries()){
    const col=i%6,[w,h]=boxes[i],px=i<12?20:36;
    const why=kind+' '+content[col]+' '+JSON.stringify({i,paint,w,h,px});
    // T is .68em, g with its descender .65em, O .73em.
    assert.ok(paint>=.55*px&&paint<=.85*px,why);
    if(col===0)assert.ok(h<.1&&w>.4*px,why);
    if(col>=3)assert.ok(w<.1&&h>.4*px,why);
  }
}

await test(async(p,k,f,q)=>{
  await p.evaluate(text=>{state.inline=true;loadFile({name:'零高度和零宽度.md',text})},text);
  await verify(p,'#paper','reader');
  assert.equal(await p.evaluate(()=>serialized()),text);
  const saved=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await saved).path(),'utf8');
  const copy=await p.context().browser().newPage();
  try{await copy.setContent(html);await verify(copy,'article','export')}finally{await copy.close()}
});
console.log('Inline and display smash/overlap arguments remain visible with zero layout extents through styled export');
