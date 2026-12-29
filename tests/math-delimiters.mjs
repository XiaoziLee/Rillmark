import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// Gecko reports a fraction's line box including unused ascender space for
// both variables. Measure the actual ink as well, in all three engines.
// Give each sibling its own color without changing advances or baselines.
async function paintedBounds(paper){
  await paper.locator('math').evaluateAll(maths=>{
    for(const index of [2,3,4,5]){
      const first=maths[index].querySelector('mo');
      first.style.color='red';
      first.parentElement.lastElementChild.style.color='green';
      first.nextElementSibling.style.color='blue';
    }
  });
  const png=await paper.screenshot({animations:'disabled',scale:'css'});
  return paper.evaluate(async (node,src)=>{
    const image=new Image();image.src='data:image/png;base64,'+src;await image.decode();
    const c=document.createElement('canvas');c.width=image.width;c.height=image.height;
    const ctx=c.getContext('2d');ctx.drawImage(image,0,0);
    const data=ctx.getImageData(0,0,c.width,c.height).data;
    const maths=node.querySelectorAll('math'),base=node.getBoundingClientRect();
    return [2,3,4,5].map(i=>{
      const box=maths[i].getBoundingClientRect();
      const range=Array.from({length:3},()=>({top:c.height,bottom:-1,left:c.width,right:-1}));
      for(let y=Math.max(0,Math.floor(box.top-base.top));y<Math.min(c.height,box.bottom-base.top);y++)
        for(let x=0;x<c.width;x++){
          const p=4*(y*c.width+x),r=data[p],g=data[p+1],b=data[p+2];
          const a=r>Math.max(g,b)+30?range[0]:g>Math.max(r,b)+30?range[1]:b>Math.max(r,g)+30?range[2]:null;
          if(!a)continue;
          a.top=Math.min(a.top,y);a.bottom=Math.max(a.bottom,y);
          a.left=Math.min(a.left,x);a.right=Math.max(a.right,x);
        }
      return range.map(a=>({...a,height:a.bottom-a.top+1}));
    });
  },png.toString('base64'));
}

await test(async(page,key,field,q)=>{
  const source=[
    '内积 $\\left\\langle x,y\\right\\rangle$ 与 $\\langle x,y\\rangle$',
    '$$\\left\\langle\\frac ab,y\\right\\rangle$$',
    '$$\\left\\langle\\int f(x)\\,dx,y\\right\\rangle$$',
    '$$\\left(\\frac ab\\right)^2+\\binom{m}k$$',
    '$$\\left|\\frac ab\\right|$$',
    '$$\\bigl\\langle x,y\\bigr\\rangle$$'
  ].join('\n\n');
  await page.evaluate(text=>loadFile({name:'fences.md',text}),source);
  await q('#inline').click();
  for(const width of [880,380]){
    await page.setViewportSize({width,height:740});
    const metrics=await q('#paper math').evaluateAll(async maths=>{
      await document.fonts.ready;
      return maths.map(m=>{
        const first=m.querySelector('mo');
        const box=el=>el.getBoundingClientRect();
        const space=parseFloat(getComputedStyle(first).marginLeft);
        const em=parseFloat(getComputedStyle(first).fontSize);
        return {
          angle:m.querySelectorAll('mo.rm-angle').length,
          size:box(first).height,
          width:box(first).width,
          gap:space,
          advance:(box(first).width+2*space)/em,
          content:box(m.querySelector('mfrac,mo[lspace="0"]')??first).height
        };
      });
    });
    const [simple,fixed,tall,integral,combination,bar,big]=metrics;
    assert.equal(simple.angle,2);
    assert.equal(fixed.angle,0);
    assert.ok(Math.abs(simple.width-fixed.width)<1,JSON.stringify(metrics));
    const ink=await paintedBounds(q('#paper'));
    for(const [i,entry] of [tall,integral,combination,bar].entries()){
      const [left,right,content]=ink[i],diagnostic=JSON.stringify({width,i,left,right,content});
      assert.ok(content.height>=16&&left.left<left.right+1&&right.left<right.right+1,diagnostic);
      assert.ok(left.right<content.left&&content.right<right.left,diagnostic);
      const height=Math.min(left.height,right.height);
      assert.ok(height+1>=content.height*.95&&Math.abs(left.height-right.height)<=1,diagnostic);
      // Only fall back from the native layout box if it is larger than
      // its painted contents by more than a pixel. Both sides still have
      // to clear the fraction or integral under the original 95% rule.
      if(entry.content>content.height+1){
        entry.size=height+1;
        entry.content=content.height;
      }
    }
    assert.ok(tall.size>=tall.content*.95&&integral.size>=integral.content*.95,JSON.stringify(metrics));
    // Blink reserves the largest glyph and needs a negative correction.
    // WebKit reserves the actual 5.97pt glyph without a negative margin.
    assert.ok(combination.gap<=0&&Math.abs(combination.advance-.597)<.012,JSON.stringify(combination));
    assert.ok(combination.size>=combination.content*.95,JSON.stringify(combination));
    assert.ok(bar.gap===0&&bar.size>=bar.content*.95);
    assert.equal(big.angle,0);
  }
  await q('#paper p mo.rm-angle').first().click();
  assert.equal(await q('.inline-preview mo.rm-angle').count(),2);
  await key.press('Escape');
  assert.deepEqual(await page.evaluate(()=>[state.text,dirty]),[source,false]);
});
console.log('Compact simple inner products, full-height angle brackets and isolated fraction spacing OK');
