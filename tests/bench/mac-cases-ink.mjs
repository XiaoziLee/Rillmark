import assert from 'node:assert/strict';
import {test} from '../browser.mjs';

// Verify the ink separately from the MathML struts. A padded row can
// report the correct height even when a numerator overlaps the next row.
const text=String.raw`$$
f(x)=\begin{cases}
\frac{1}{2}&x=0\\
\frac{1}{3}&x=1\\
\sqrt{x}&x=2\\
\dfrac{1}{2}&x=3\\
\dfrac{1}{2}&x=4
\end{cases}
$$`;
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'笔画.md',text}),text);
  for(const px of [24,40,60]){
    const samples=await p.evaluate(async px=>{
      const board=document.createElement('div');
      board.id='case-ink';
      board.style.cssText='position:fixed;top:0;left:0;display:flex;align-items:center;justify-content:center;width:670px;height:620px;z-index:9999;color:black;background:white';
      const m=paper.querySelector('math').cloneNode(true);
      m.style.cssText='display:inline;display:inline math;padding:0;overflow:visible;color:black;font-size:'+px+'px';
      board.append(m);
      document.body.append(board);
      const terms=[...m.querySelectorAll('.rm-mixed-cases :is(mfrac,msqrt)')];
      for(const atom of terms){
        atom.firstElementChild.style.color='red';
        if(atom.children.length===2)atom.lastElementChild.style.color='blue';
      }
      m.getBoundingClientRect();await document.fonts.ready;
      return terms.map(atom=>{
        const box=atom.getBoundingClientRect(),row=atom.closest('mtr').getBoundingClientRect();
        return [Math.floor(box.left),Math.ceil(box.right),Math.floor(row.top),Math.ceil(row.bottom)];
      });
    },px);
    assert.equal(samples.length,5);
    const board=q('#case-ink'),png=await board.screenshot({scale:'css',animations:'disabled'});
    const rows=await board.evaluate(async(el,{url,samples})=>{
      el.remove();
      const img=new Image();img.src=url;await img.decode();
      const cv=document.createElement('canvas');cv.width=img.width;cv.height=img.height;
      const ctx=cv.getContext('2d');ctx.drawImage(img,0,0);
      return samples.map(([x,right,y,bottom])=>{
        const w=right-x,h=bottom-y,data=ctx.getImageData(x,y,w,h).data;
        const black=[],red=[],blue=[];
        for(let i=0;i<h;i++)for(let j=0;j<w;j++){
          const off=4*(w*i+j),r=data[off],g=data[off+1],b=data[off+2];
          if(r>b+75)red.push(y+i);
          if(b>r+75)blue.push(y+i);
          if(Math.max(r,g,b)<165)black.push(y+i);
        }
        const span=a=>a.length?[a[0],a.at(-1)]:[];
        return {black:span(black),red:span(red),blue:span(blue),top:y,bottom};
      });
    },{url:'data:image/png;base64,'+png.toString('base64'),samples});
    const why=JSON.stringify({px,rows});
    let end=-1;
    for(const [i,{black,red,blue}] of rows.entries()){
      assert.equal(black.length,2,why);assert.equal(red.length,2,why);
      if(i===2){
        assert.equal(blue.length,0,why);
        assert.ok(black[0]>end+1&&red[0]>black[0]+.1*px,why);
        end=Math.max(black[1],red[1]);
      }else{
        assert.equal(blue.length,2,why);
        assert.ok(red[0]>end+1&&black[0]>red[1]&&blue[0]>black[1],why);
        end=blue[1];
      }
    }
    console.log(why);
  }
});
console.log('TeX fraction rules, radical clearance and adjacent row ink checked at 24, 40 and 60 CSS pixels');
