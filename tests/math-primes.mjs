import {writeFile} from 'node:fs/promises';
import {test,browserType} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// TeX Live 2026, 10pt article with amsmath. Record width, height and
// depth of each \setbox0=\hbox{$\textstyle ...$} in TeX points.
const rows=[
  ["f'",8.77782,7.51782,1.94444],
  ["f''",11.08337,7.51782,1.94444],
  ["f'''",13.38893,7.51782,1.94444],
  ["f''''",15.69449,7.51782,1.94444],
  ["x'",8.52083,7.51782,0],
  ["x''",10.82639,7.51782,0],
  ["x'''",13.13194,7.51782,0],
  ["x''''",15.4375,7.51782,0],
  ["F'",10.62502,7.51782,0],
  ["F''",12.93057,7.51782,0],
  ["F'''",15.23613,7.51782,0],
  ["g''''",14.8507,7.51782,1.94444],
  ["f'(x)",22.27089,7.51782,2.5],
  ["f''(x)",24.57645,7.51782,2.5],
  ["F''''(t)",28.9306,7.51782,2.5],
  ["g'(x)",21.4271,7.51782,2.5],
  ["y''(t)",21.76163,7.51782,2.5],
  ["\\theta'",7.77779,7.51782,0],
  ["\\lambda''",10.94447,7.51782,0],
  ["\\alpha'''",13.85071,7.51782,0],
  ["\\Gamma'",9.05557,7.51782,0],
  ["\\Omega''",12.33334,7.51782,0],
  ["\\delta_i'",7.77373,7.51782,2.60292],
  ["f_i'",8.77782,7.51782,2.60292],
  ["x'_{i+1}",19.1696,7.51782,3.43626],
  ["y''_i",10.37271,7.51782,2.60292],
  ["x^\\prime",8.52083,7.51782,0],
  ["{f}'",8.77782,7.51782,1.94444],
  ["x^{\\prime\\prime}",10.82639,7.51782,0],
  ["x^{\\prime 2}",12.50696,8.14003,0],
  ["x'^2",12.50696,8.14003,0],
  ["f_{n}'",10.33919,7.51782,2.47217],
  ["F_{x}'",11.46529,7.51782,2.47217],
  ["x_i^\\prime",9.04456,7.51782,2.60292],
  ["y_{2}^{\\prime\\prime}",10.37271,7.51782,2.4821],
  ["\\left(f'\\right)",16.55562,7.51782,2.5],
  ["\\left(x''\\right)",18.60419,7.51782,2.5]
];
await test(async(p,k,f,q)=>{
  const peak=[0,0,0],failures=new Map();
  // Gecko reports the surrounding font line for inline <math>. The
  // scripted base is the highest box in these samples. A trailing
  // closing parenthesis, where present, supplies the lowest edge.
  // Keep measuring the width on the original complete expression.
  const bounds=browserType.name()==='firefox'?{
    top:':scope > :is(mpadded,mrow):first-child',
    bottom:':scope > :is(mpadded,mrow,mo):last-child',
  }:undefined;
  await mixedMath(p,q,rows,(actual,ref,why)=>{
    for(const [i,key] of ['width','above','below'].entries()){
      const diff=Math.abs(actual[key]-ref[key]);
      peak[i]=Math.max(peak[i],diff);
      if(diff>.08)failures.set(ref.tex,[key,actual[key],ref[key]]);
    }
  },bounds);
  if(process.env.RILLMARK_MATH_METRICS)console.log('Maximum errors in pt',peak);
  assert.equal(failures.size,0,JSON.stringify([...failures]));
});

// Print the same variables in TeX Live at 722.7 dpi with the script
// alone painted red. A blue rule marks the left edge and the baseline.
// A prime's ink starts .25 pt past the italic advance and spans 1.8 pt.
// Read actual pixels in addition to measuring the surrounding MathML.
async function readInk(page,root,size){
 const before=await page.evaluate(async({root,size})=>{
   const samples=document.querySelectorAll(root+' math');
   const box=document.createElement('div');
   box.id='prime-proof';
   box.style.cssText='display:grid;grid-template-columns:repeat(4,229px);grid-auto-rows:147px;place-items:center;position:fixed;top:0;left:0;z-index:9999;background:white;color:black';
   for(const src of samples){
     const m=src.cloneNode(true);
     m.style.cssText='font-size:'+size+'px;color:black;display:math;overflow:visible;margin:0';
     const mark=document.createElementNS(m.namespaceURI,'mspace');
     m.append(mark);
     for(const op of m.querySelectorAll('mo'))if(/[′″‴⁗]/.test(op.textContent))op.style.color='red';
     box.append(m);
   }
   document.body.append(box);box.getBoundingClientRect();await document.fonts.ready;
   return Array.from(box.querySelectorAll('math'),m=>[m.getBoundingClientRect().left,m.lastChild.getBoundingClientRect().top]);
 },{root,size});
 const area=page.locator('#prime-proof');
 const png=await area.screenshot({animations:'disabled',scale:'css'});
 if(process.env.RILLMARK_INK_DIR)await writeFile(process.env.RILLMARK_INK_DIR+'/prime-'+root.slice(1)+'-'+size+'.png',png);
 return area.evaluate(async(area,{data,before,size})=>{
   area.remove();
   const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();
   const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
   const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
   const rgba=ctx.getImageData(0,0,c.width,c.height).data;
   return before.map(([x0,y0],i)=>{
     const xs=[],ys=[],left=i%4*229,top=Math.floor(i/4)*147;
     for(let y=top;y<top+147;y++)for(let x=left;x<left+229;x++){
       const n=4*(y*c.width+x);
       if(rgba[n]>rgba[n+2]+64){xs.push(x);ys.push(y)}
     }
     if(!xs.length)return [];
     return [Math.min(...xs)-x0,Math.max(...xs)+1-x0,y0-ys[0],y0-ys.at(-1)-1].map(v=>Math.round(v*1000/size)/100);
   });
 },{data:png.toString('base64'),before,size});
}
await test(async(p,k,f,q)=>{
  const bases=[['f',5.972],['x',5.715],['F',7.819],['\\theta',4.972],['f_i',5.972]];
  const terms=bases.flatMap(([letter])=>[1,2,3,4].map(n=>letter+"'".repeat(n)));
  for(const display of [false,true]){
    const delim=display?'$$':'$';
    const text=terms.map(row=>delim+row+delim).join('\n\n');
    await p.evaluate(text=>{state.inline=true;loadFile({name:'Curves.md',text})},text);
    assert.equal(await q('#paper .rm-prime').count(),terms.length);
    for(const size of [20,36,96]){
      const ink=await readInk(p,'#paper',size);
      assert.equal(ink.length,terms.length);
      for(const [i,row] of ink.entries()){
        const message=JSON.stringify({tex:terms[i],display,size,row});
        assert.equal(row.length,4,message);
        assert.ok(row[2]>row[3]&&row[3]>2.5,message);
        if(browserType.name()!=='webkit')continue;
        const left=bases[Math.floor(i/4)][1]+.25,shift=display?.5:0;
        const expected=[left,left+1.8+2.30556*(i%4),7.6+shift,4+shift];
        row.forEach((value,j)=>assert.ok(Math.abs(value-expected[j])<.31+10/size,message));
      }
    }
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }
});
console.log('One to four derivative marks retain the TeX script height and clear their letter and subscript');
