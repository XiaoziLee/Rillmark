import assert from 'node:assert/strict';

// A wrong second-level font can leave the bounding boxes intact while
// crashing a label into the fraction rule. Isolate the reader's first
// fraction at 64 CSS px. Colors are only measurement aids.
export async function fractionInk(page,selector){
  await page.evaluate(selector=>{
    const copy=document.querySelector('#paper p math').cloneNode(true);
    const box=document.createElement('div');box.id='fraction-proof';
    box.style.cssText='display:flex;align-items:center;justify-content:center;width:200px;height:160px;position:fixed;top:0;left:0;z-index:9999;background:white;color:black';
    copy.style.fontSize='64px';copy.style.color='black';
    for(const m of copy.querySelectorAll(selector)){
      m.firstElementChild.style.color='blue';
      m.lastElementChild.style.color='red';
      if(m.children.length===3)m.children[1].style.color='lime';
    }
    box.append(copy);document.body.append(box);
  },selector);
  const box=page.locator('#fraction-proof');
  const png=await box.screenshot({scale:'css',animations:'disabled'});
  const result=await box.evaluate(async(el,data)=>{
    el.remove();
    const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();
    const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
    const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
    const rgba=ctx.getImageData(0,0,c.width,c.height).data;
    const bar=[],labels=[],letters=[],indices=[];
    for(let y=0;y<c.height;y++){
      let count=0;
      for(let x=0;x<c.width;x++){
        const i=4*(y*c.width+x),r=rgba[i],g=rgba[i+1],b=rgba[i+2];
        if(Math.max(r,g,b)<128)count++;
        if(r>b+127)labels.push(y);
        if(b>r+127)letters.push(y);
        if(g>Math.max(r,b)+127)indices.push(y);
      }
      if(count>=35)bar.push(y);
    }
    const bounds=(a)=>[a[0],a.at(-1)];
    const halves=a=>[bounds(a.filter(y=>y<bar[0])),bounds(a.filter(y=>y>bar.at(-1)))];
    return {bar:bounds(bar),labels:halves(labels),letters:halves(letters),indices:halves(indices)};
  },png.toString('base64'));
  if(process.env.RILLMARK_MATH_METRICS)console.log('Label and variable pixels',JSON.stringify(result));
  const {bar,labels,letters}=result;
  const why=JSON.stringify(result);
  assert.ok(bar[1]-bar[0]>=1&&bar[1]-bar[0]<=3,why);
  assert.ok(Math.max(labels[0][1],letters[0][1])<bar[0]-1,why);
  assert.ok(Math.min(labels[1][0],letters[1][0])>bar[1]+1,why);
  if(selector==='msubsup'){
    assert.ok(result.indices[0][1]<bar[0]-1&&result.indices[1][0]>bar[1]+1,why);
    return result;
  }
  return labels;
}
