import assert from 'node:assert/strict';
import {test} from '../browser.mjs';

// Classify painted pixels, independent of the reported MathML extents.
// The bar is black and the base glyph is red on this temporary board.
await test(async(p,k,f,q)=>{
  const names=['v','x','p','y','b','A','T','1','\\mu','\\tau'];
  await p.evaluate(text=>loadFile({name:'横线.md',text}),names.map(c=>'$$\\bar{'+c+'}$$').join('\n\n'));
  for(const px of [16,24,36,48,60]){
    await p.evaluate(async px=>{
      const board=document.createElement('div');board.id='ink';
      board.style.cssText='position:fixed;inset:0 auto auto 0;display:flex;align-items:center;width:900px;height:114px;background:white;z-index:9000';
      for(const atom of paper.querySelectorAll('math')){
        const m=atom.cloneNode(true);
        m.style.cssText='display:inline;display:inline math;overflow:visible;width:90px;margin:auto;color:black;font-size:'+px+'px';
        m.querySelector('mover').firstElementChild.style.color='red';
        board.append(m);
      }
      document.body.append(board);board.getBoundingClientRect();await document.fonts.ready;
    },px);
    const board=q('#ink'),png=await board.screenshot({scale:'css',animations:'disabled'});
    const rows=await board.evaluate(async(el,url)=>{
      el.remove();
      const img=new Image();img.src=url;await img.decode();
      const cv=document.createElement('canvas');cv.width=img.width;cv.height=img.height;
      const ctx=cv.getContext('2d');ctx.drawImage(img,0,0);
      return Array.from({length:10},(_,cell)=>{
        const data=ctx.getImageData(cell*90,0,90,img.height).data;
        let top=Infinity,bottom=-1,ink=0;
        for(let y=0;y<img.height;y++)for(let x=0;x<90;x++){
          const i=4*(y*90+x);
          if(data[i]-data[i+1]>65)top=Math.min(top,y);
          if(Math.max(data[i],data[i+1],data[i+2])<180){bottom=Math.max(bottom,y);ink++}
        }
        return {top,bottom,ink};
      });
    },'data:image/png;base64,'+png.toString('base64'));
    for(const [i,{top,bottom,ink}] of rows.entries()){
      assert.ok(ink>=Math.floor(px*.27)&&bottom>=0&&top>bottom+1&&top-bottom<px*.27,JSON.stringify({px,symbol:names[i],top,bottom,ink}));
    }
    console.log(px+'px clear rows '+rows.map(r=>r.top-r.bottom-1).join(' '));
  }
});
console.log('Separated painted bars and base glyphs for ten symbols at five sizes');
