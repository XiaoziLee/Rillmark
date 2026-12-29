import {geckoInk} from './math-ink.mjs';

// Blink and WebKit paint the empty mtext, Gecko paints its parent row.
// In Gecko a letter's rectangle is one full text line, regardless of the
// character. Hide only the accent and measure the base's actual ink.
export async function waveMetrics(target,px,measureInkTop=false){
  const marks=target.locator('mover > .rm-wave');
  let bodies=[];
  // A lowercase accent can sit entirely inside Gecko's minimum line
  // box. In that case measure its actual top edge against the baseline.
  const full=measureInkTop?await geckoInk(target,px,px*Math.round(96/px)):[];
  if(process.env.RILLMARK_ENGINE==='firefox'){
    await marks.evaluateAll(rows=>rows.forEach(row=>row.style.visibility='hidden'));
    try{bodies=await geckoInk(target,px,72);}
    finally{await marks.evaluateAll(rows=>rows.forEach(row=>row.style.removeProperty('visibility')));}
  }
  return target.locator('math').evaluateAll(async(ms,{px,bodies,full})=>{
    for(const m of ms){
      m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
      m.append(document.createElementNS(m.namespaceURI,'mspace'));
    }
    ms[0].getBoundingClientRect();
    await document.fonts.ready;
    const rect=e=>e.getBoundingClientRect();
    return ms.map((m,i)=>{
      const box=rect(m),y=rect(m.lastElementChild).top;
      m.lastElementChild.remove();
      const pt=v=>v/px*10;
      const row=m.querySelector('mover > .rm-wave'),base=rect(row.previousElementSibling);
      const mark=rect(bodies.length?row:row.querySelector('mtext'));
      const offset=pt((mark.left+mark.right-base.left-base.right)/2);
      const above=pt(y-(bodies.length?mark.top:box.top));
      // TeX reserves the same height and depth for + and −. The
      // latter has almost no ink of its own below the baseline.
      const strut=row.previousElementSibling.querySelector('mspace[depth]');
      const below=bodies.length?Math.max(bodies[i].below,strut?pt(rect(strut).bottom-y):0):pt(box.bottom-y);
      const gap=pt(y-mark.bottom)-(bodies[i]?.above??pt(y-base.top));
      const top=full.length?full[i].above-above:pt(mark.top-(bodies.length?rect(row.parentElement).top:box.top));
      return {width:pt(box.width),above,below,offset,ink:pt(mark.width),rise:pt(mark.height),gap,top};
    });
  },{px,bodies,full});
}
