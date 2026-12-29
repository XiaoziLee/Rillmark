import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';

// Separate the black root from both scripts. Geometry alone cannot
// detect missing glyphs or an overlong checkmark painted below the text.
export async function scriptedRadical(q,rows,label){
  const positions=await q('#paper math').evaluateAll(async terms=>{
    const board=document.createElement('div');board.id='scripted-roots';
    board.style.cssText='position:absolute;top:0;left:0;display:grid;grid-template-columns:repeat(3,440px);background:white;color:black;z-index:9999';
    for(const term of terms){
      const math=term.cloneNode(true);
      math.style.cssText='font-size:60px;color:black';
      math.querySelector('msqrt').firstElementChild.style.color='#999';
      for(const pair of math.querySelectorAll('msub,msubsup')){
        // A separate lower index can share rows with a superscript on
        // another letter. Check the vertical gap only within a pair.
        pair.children[1].style.color=pair.children[2]?'red':'#ff9900';
        if(pair.children[2])pair.children[2].style.color='blue';
      }
      const cell=document.createElement('div'),mark=document.createElement('span');
      cell.style.cssText='height:156px;line-height:0;text-align:center;white-space:nowrap';
      mark.style.cssText='display:inline-block;vertical-align:baseline;height:96px;width:0';
      cell.append(mark,math);board.append(cell);
    }
    document.body.append(board);board.getBoundingClientRect();await document.fonts.ready;
    const rect=t=>t.getBoundingClientRect(),start=rect(board);
    return [...board.children].map(cell=>({
      x:rect(cell).left-start.left,y:rect(cell).top-start.top,
      baseline:rect(cell.firstElementChild).bottom-rect(cell).top
    }));
  });
  const qBoard=q('#scripted-roots');
  const png=await qBoard.screenshot({scale:'css',animations:'disabled'});
  if(process.env.RILLMARK_INK_DIR)await writeFile(process.env.RILLMARK_INK_DIR+'/'+label+'-'+process.env.RILLMARK_ENGINE+'.png',png);
  const paints=await qBoard.evaluate(async(board,{positions,url})=>{
    board.remove();
    const image=new Image();image.src=url;await image.decode();
    const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
    const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
    return positions.map(({x,y,baseline})=>{
      const data=ctx.getImageData(x,y,440,156).data;
      const top=[],dark=[],upper=[],lower=[],single=[];
      for(let row=0;row<156;row++){
        let run=0,max=0;
        for(let col=0;col<440;col++){
          const i=4*(row*440+col),r=data[i],g=data[i+1],b=data[i+2];
          if(Math.max(r,g,b)<128){max=Math.max(max,++run);dark.push(row)}
          else run=0;
          if(r>b+127)(g>b+64?single:lower).push(row);
          if(b>r+127)upper.push(row);
        }
        if(max>24)top.push(row);
      }
      const bounds=rows=>[rows[0],rows.at(-1)];
      return {rule:bounds(top),lower:bounds(lower),upper:bounds(upper),single:bounds(single),
        above:(baseline-top[0])/6,below:(dark.at(-1)+1-baseline)/6};
    });
  },{positions,url:'data:image/png;base64,'+png.toString('base64')});
  assert.equal(paints.length,rows.length);
  const peak=[0,0];
  for(const [i,paint] of paints.entries()){
    const [tex,,above,below]=rows[i],{rule,lower,upper,single}=paint;
    const why=JSON.stringify({tex,paint,above,below});
    assert.ok(rule[1]>rule[0],why);
    if((tex.match(/_/g)||[]).length>(tex.match(/\^/g)||[]).length){
      assert.ok(single[1]>single[0]&&single[0]>rule[1]+1,why);
    }
    if(tex.includes('^')){
      assert.ok(lower[1]>lower[0],why);
      assert.ok(upper[0]>rule[1]+1&&upper[1]>upper[0]&&lower[0]>upper[1]+1,why);
    }else{
      assert.ok(upper[0]==null&&lower[0]==null,why);
    }
    // TeX reserves one .4pt rule of white space above the overbar.
    const top=Math.abs(paint.above+.4-above),tip=Math.abs(paint.below-below);
    assert.ok(top<.26&&tip<.2,why);
    peak[0]=Math.max(peak[0],top);peak[1]=Math.max(peak[1],tip);
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Radical ink errors in pt, top / tip',peak);
}
