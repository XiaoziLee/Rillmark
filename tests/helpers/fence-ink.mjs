import {writeFile} from 'node:fs/promises';

export async function fenceInk(q,label,size=60,width=190,above=76,below=48){
  // Direct ink check. Inline MathML bounds in Gecko sometimes report
  // the surrounding text line; also, a blank fence still takes space.
  // Size the original text first and magnify the paint separately.
  // This keeps width and axis checks in comparable TeX units.
  const cells=await q('#paper math').evaluateAll(async(terms,{size,width,above,height})=>{
    const zoom=60/size;
    const box=document.createElement('div');box.id='fence-proof';
    box.style.cssText='position:absolute;top:0;left:0;display:grid;grid-template-columns:repeat('+(width>240?3:4)+','+width+'px);background:white;z-index:9999';
    for(const src of terms){
      const m=src.cloneNode(true);
      m.style.cssText='color:black;font-size:'+size+'px';
      const pair=m.querySelector('.rm-text-pair,.rm-text-bars');
      if(pair){
        // Ignore non-fraction endpoints, signs and punctuation when
        // scanning the two outermost black shapes of an interval.
        pair.style.color='#888';
        pair.firstElementChild.style.color='black';
        pair.lastElementChild.style.color='black';
      }
      const power=m.querySelector('.rm-fence-power > msup > mpadded:last-child');
      if(power)power.style.color='rgb(155,0,155)';
      for(const frac of m.querySelectorAll('mfrac')){
        frac.style.color='green';
        frac.firstElementChild.style.color='blue';
        frac.lastElementChild.style.color='red';
      }
      const cell=document.createElement('div'),marker=document.createElement('span');
      cell.style.cssText='height:'+height+'px;white-space:nowrap;text-align:center;line-height:0';
      marker.style.cssText='display:inline-block;width:0;vertical-align:baseline';
      const row=document.createElement('div');
      row.style.cssText='width:'+width/zoom+'px;transform-origin:top left;transform:scale('+zoom+')';
      marker.style.height=above/zoom+'px';
      row.append(marker,m);
      cell.append(row);box.append(cell);
    }
    document.body.append(box);box.getBoundingClientRect();await document.fonts.ready;
    const rect=n=>n.getBoundingClientRect(),ref=rect(box);
    return [...box.children].map(cell=>({x:rect(cell).x-ref.x,y:rect(cell).y-ref.y,
      left:rect(cell.firstElementChild.lastElementChild).left-rect(cell).left,
      baseline:rect(cell.firstElementChild.firstElementChild).bottom-rect(cell).top}));
  },{size,width,above,height:above+below});
  const box=q('#fence-proof'),png=await box.screenshot({scale:'css',animations:'disabled'});
  if(process.env.RILLMARK_INK_DIR)await writeFile(process.env.RILLMARK_INK_DIR+'/'+label+'-'+process.env.RILLMARK_ENGINE+'.png',png);
  const data=await box.evaluate(async(box,{cells,url,width,height})=>{
    box.remove();
    const img=new Image();img.src=url;await img.decode();
    const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
    const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
    return cells.map(({x,y,left,baseline})=>{
      const {data}=ctx.getImageData(x,y,width,height);
      const bars=[],upper=[],lower=[],axis=[],powerX=[],powerY=[];
      for(let i=0;i<width;i++){
        let first=height,last=-1;
        for(let j=0;j<height;j++){
          const n=(j*width+i)*4,r=data[n],g=data[n+1],b=data[n+2];
          if(r>g+80&&b>g+80){powerX.push(i);powerY.push(j);}
          if(b>r+127)upper.push(j);
          if(r>b+127)lower.push(j);
          if(g>r+48&&g>b+48)axis.push(j);
          if(Math.max(r,g,b)<128){first=Math.min(first,j);last=j;}
        }
        if(first>last)continue;
        const prev=bars.at(-1);
        if(prev&&prev.right===i-1){
          prev.right=i;prev.first=Math.min(prev.first,first);prev.last=Math.max(prev.last,last);
        }else bars.push({left:i,right:i,first,last});
      }
      return {bars:bars.map(b=>[(b.left-left)/6,(b.right+1-left)/6,(baseline-b.first)/6,
        (b.last+1-baseline)/6]),top:Math.max(...upper),bottom:Math.min(...lower),
        rule:[Math.min(...axis),Math.max(...axis)],
        power:powerX.length ? [(Math.min(...powerX)-left)/6,(Math.max(...powerX)+1-left)/6,
          (baseline-Math.min(...powerY))/6,(baseline-Math.max(...powerY)-1)/6] : null};
    });
  },{cells,width,height:above+below,url:'data:image/png;base64,'+png.toString('base64')});
  return data;
}
