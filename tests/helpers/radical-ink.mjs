import {writeFile} from 'node:fs/promises';

export async function radicalInk(q,label,width=224,height=136,baseline=82){
  // The outer MathML rectangle in Firefox reflects the surrounding
  // line of prose. Check the painted strokes on all three engines.
  const cells=await q('#paper math').evaluateAll(async(ms,{width,height,baseline})=>{
    const board=document.createElement('div');board.id='root-proof';
    board.style.cssText='position:absolute;top:0;left:0;z-index:9999;display:grid;color:black;background:white';
    board.style.gridTemplateColumns=`repeat(${Math.floor(1008/width)},${width}px)`;
    for(const src of ms){
      const m=src.cloneNode(true);
      m.style.cssText='font-size:60px;color:black';
      for(const el of m.querySelectorAll('mrow > mo, mrow > mn'))el.style.color='#aaa';
      const ratio=m.querySelector('mfrac');
      // Leave all radical bars black. A minus or plus-minus next to
      // a radical should not be classified as a second horizontal rule.
      for(const [i,side] of [...ratio.children].entries()){
        const roots=side.querySelectorAll('msqrt > mpadded');
        if(roots.length)for(const el of side.querySelectorAll('mi,mo,mn')){
          if(!el.closest('msqrt'))el.style.color='#aaa';
        }
        for(const part of roots.length?roots:[side])part.style.color=i?'red':'blue';
      }
      const row=document.createElement('div'),mark=document.createElement('span');
      row.style.cssText='height:'+height+'px;white-space:nowrap;text-align:center;line-height:0';
      mark.style.cssText='display:inline-block;height:'+baseline+'px;width:0;vertical-align:baseline';
      row.append(mark,m);board.append(row);
    }
    document.body.append(board);board.getBoundingClientRect();await document.fonts.ready;
    const rect=n=>n.getBoundingClientRect(),start=rect(board);
    return [...board.children].map(row=>({x:rect(row).left-start.left,y:rect(row).top-start.top,
      baseline:rect(row.firstElementChild).bottom-rect(row).top}));
  },{width,height,baseline});
  const board=q('#root-proof');
  const png=await board.screenshot({scale:'css',animations:'disabled'});
  if(process.env.RILLMARK_INK_DIR)await writeFile(process.env.RILLMARK_INK_DIR+'/'+label+'-'+process.env.RILLMARK_ENGINE+'.png',png);
  const ink=await board.evaluate(async(board,{cells,url,width,height})=>{
    board.remove();
    const img=new Image();img.src=url;await img.decode();
    const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
    const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
    return cells.map(({x,y,baseline})=>{
      const a=ctx.getImageData(x,y,width,height).data;
      const lines=[],num=[],den=[],dark=[];
      for(let j=0;j<height;j++){
        let run=0,span=0;
        for(let i=0;i<width;i++){
          const at=(j*width+i)*4,r=a[at],g=a[at+1],b=a[at+2];
          if(b>r+127)num.push(j);
          if(r>b+127)den.push(j);
          if(Math.max(r,g,b)<128){span=Math.max(span,++run);dark.push(j)}
          else run=0;
        }
        if(span>=17)lines.push(j);
      }
      const bounds=arr=>[arr[0],arr.at(-1)];
      const axis=baseline-15;
      const top=bounds(lines.filter(j=>j<axis-3));
      const bar=bounds(lines.filter(j=>Math.abs(j-axis)<=3));
      const low=bounds(lines.filter(j=>j>axis+3));
      return {top,bar,low,num:bounds(num),den:bounds(den),above:(baseline-top[0])/6,
        below:(dark.at(-1)+1-baseline)/6,axis:(baseline-(bar[0]+bar[1]+1)/2)/6};
    });
  },{cells,width,height,url:'data:image/png;base64,'+png.toString('base64')});
  return ink;
}
