import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

// Boxes can be correct while inherited zero line-height moves actual ink.
// Color two sets of glyphs independently and inspect a CSS-resolution capture.
async function measure(area,sizes){
  const bounds=await area.evaluate(async(el,sizes)=>{
    const rect=node=>node.getBoundingClientRect();
    const rows=[...el.querySelectorAll('p')].filter(row=>row.querySelector('math'));
    rows.forEach((row,i)=>{
      const m=row.querySelector('math');
      row.style.cssText='display:flex;align-items:center;justify-content:center;height:'+(2*sizes[i]+20)+'px;background:white';
      m.style.fontSize=sizes[i]+'px';
      for(const op of m.querySelectorAll('mo'))op.style.color='red';
      for(const mn of m.querySelectorAll('mn,mi'))mn.style.color='blue';
    });
    rect(el);await document.fonts.ready;
    return rows.map(row=>[rect(row).top-rect(el).top,rect(row).bottom-rect(el).top]);
  },sizes);
  assert.equal(bounds.length,sizes.length);
  const png=await area.screenshot({animations:'disabled',scale:'css'});
  const ink=await area.evaluate(async(_,src)=>{
    const image=new Image();image.src='data:image/png;base64,'+src.data;await image.decode();
    const c=document.createElement('canvas');c.width=image.width;c.height=image.height;
    const ctx=c.getContext('2d');ctx.drawImage(image,0,0);
    const pixels=ctx.getImageData(0,0,c.width,c.height).data;
    return src.bounds.map(([a,b])=>{
      const red=[],blue=[];
      for(let y=Math.max(0,Math.ceil(a));y<Math.min(c.height,Math.floor(b));y++){
        let fence=false,glyph=false;
        for(let x=0;x<c.width;x++){
          const i=4*(y*c.width+x),r=pixels[i],v=pixels[i+2];
          // Count a pixel only when coverage exceeds half. The faint
          // anti-aliased edges otherwise enlarge both sides of the box.
          if(r>v+127)fence=true;
          if(v>r+127)glyph=true;
        }
        if(fence)red.push(y);if(glyph)blue.push(y);
      }
      const center=rows=>(rows[0]+rows.at(-1))/2;
      return {offset:center(blue)-center(red),height:blue.at(-1)-blue[0]+1,
        breaks:blue.filter((y,i)=>i&&y>blue[i-1]+1).length};
    });
  },{data:png.toString('base64'),bounds});
  if(process.env.RILLMARK_MATH_METRICS)console.log(JSON.stringify(ink));
  for(const [i,px] of sizes.entries()){
    const m=ink[i],why=px+' '+JSON.stringify(m);
    assert.equal(m.breaks,1,why);
    // In latinmodern-math.otf (1000 units per em) the first row's 1/2
    // reaches 666 above the baseline, the last row's 3 reaches 22 below.
    // Ink bounds thus exceed the TeX layout box by .0294em.
    const painted=.6+.7*(.666+.022);
    assert.ok(Math.abs(m.height-painted*px)<2,why);
    assert.ok(Math.abs(m.offset)<=1.5,why);
  }
}
await test(async(p,k,f,q)=>{
  const sizes=[16,24,32,48,64,80];
  const doc=sizes.map(()=>'$\\begin{psmallmatrix}1&22\\\\333&4\\end{psmallmatrix}$').join('\n\n');
  await p.evaluate(text=>{state.inline=true;loadFile({name:'数字笔画.md',text})},doc);
  await measure(q('#paper'),sizes);
  assert.equal(await p.evaluate(()=>serialized()),doc);
  for(const mode of ['export-html','export-plain']){
    const saved=p.waitForEvent('download');
    await q('#export').click();await q('#'+mode).click();
    const html=await readFile(await (await saved).path(),'utf8');
    if(mode==='export-plain'){
      // The plain exporter removes both the zero strut and its override.
      assert.equal((html.match(/<mn>/g)||[]).length,sizes.length*4);
      assert.doesNotMatch(html,/<m(?:n|td)[^>]*style=/);
      continue;
    }
    assert.equal((html.match(/<mn style="[^"]*line-height:\s*normal/g)||[]).length,sizes.length*4);
    const copy=await p.context().browser().newPage({viewport:{width:960,height:1200}});
    try{await copy.setContent(html);await measure(copy.locator('article'),sizes)}finally{await copy.close()}
  }
},{width:960,height:1200});
console.log('Two-row numeric grids keep ink centered inside natural parentheses at six sizes and in exported HTML');
