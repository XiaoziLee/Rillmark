// In Gecko, getBoundingClientRect() of inline MathML can return the
// surrounding line, identical for a sign, a radical and a large integral.
// Keep the input font size (including Gecko's script size floor), enlarge
// only the paint, and compare its bounds to a zero-size MathML baseline.
// The returned distances are in TeX points at ten points per em.
export async function geckoInk(target,size,scale=128){
  if(process.env.RILLMARK_ENGINE!=='firefox')return [];
  const items=target.locator('math'),page=items.first().page();
  const board=page.locator('#measure-math-ink');
  try{
    const rows=await items.evaluateAll(async (nodes,{size,scale})=>{
      const wrap=document.createElement('div');
      wrap.id='measure-math-ink';
      wrap.style.cssText='background:white;z-index:99999;position:absolute;left:0;top:0;width:max-content;margin:0;padding:0;line-height:0;white-space:nowrap;transform-origin:top left';
      wrap.style.fontSize=size+'px';
      wrap.style.transform='scale('+scale/size+')';
      document.body.append(wrap);
      for(const m of nodes){
        // Prevent the editor or a printed column splitting one probe
        // into several visual lines as the font size changes.
        m.parentElement.style.whiteSpace='nowrap';
        m.parentElement.style.minWidth='max-content';
        const row=document.createElement('div');
        row.style.cssText='padding:.5em;background:white;color:black;line-height:0';
        // Place successive translated limits on the same device-pixel
        // grid. The height must clear both limits and their line boxes.
        if(m.querySelector('msubsup > .rm-bounds')){
          row.style.boxSizing='content-box';
          row.style.height='3em';
        }
        const clone=m.cloneNode(true);
        clone.style.cssText='display:inline;display:inline math;font-size:inherit;margin:0;padding:0;overflow:visible;color:black';
        clone.append(document.createElementNS(m.namespaceURI,'mspace'));
        row.append(clone);wrap.append(row);
      }
      const rect=e=>e.getBoundingClientRect();
      rect(wrap);
      await document.fonts.ready;
      const origin=rect(wrap);
      return [...wrap.children].map(row=>{
        const math=row.firstElementChild;
        return {y:rect(math.lastElementChild).top-origin.top,
          top:Math.round(rect(row).top-origin.top)+3,
          bottom:Math.round(rect(row).bottom-origin.top)-3};
      });
    },{size,scale});
    const png=await board.screenshot({animations:'disabled',scale:'css',timeout:15000});
    return await board.evaluate(async(_, {rows,png,scale})=>{
      const image=new Image();image.src='data:image/png;base64,'+png;await image.decode();
      const c=document.createElement('canvas');c.width=image.width;c.height=image.height;
      const ctx=c.getContext('2d');ctx.drawImage(image,0,0);
      const pixels=ctx.getImageData(0,0,c.width,c.height).data;
      return rows.map(({top,bottom,y})=>{
        let first=bottom,last=top;
        for(let j=top;j<bottom;j++){
          // Exclude the outer white padding and any partial edge pixel.
          for(let x=8;x<c.width-8;x++)if(pixels[4*(j*c.width+x)]<239){
            first=Math.min(first,j);last=j;break;
          }
        }
        if(first>last||first<=top||last>=bottom-1)throw Error('Missing or clipped formula ink');
        return {above:10*(y-first)/scale,below:10*(last+1-y)/scale};
      });
    },{rows,png:png.toString('base64'),scale});
  }finally{await board.evaluate(node=>node.remove())}
}
