import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath, amssymb. Each width comes from
// \setbox0=\hbox{$\displaystyle ...$} followed by \the\wd0.
const rows=[
  ["\\overbrace{a+b+c}^{n=3}",38.34938],
  ["\\underbrace{d+e+f}_{k=3}",40.27766],
  ["\\overbrace{a+b+c}",38.34938],
  ["\\underbrace{a+b+c}",38.34938],
  ["\\overbrace{a+b+c}^{n=3}=\\underbrace{a+b+c}_{k=3}",90.03198],
  ["\\overbrace{a+b+c}^{n=3}=\\underbrace{d+e+f}_{k=3}",91.96027],
  ["\\overbrace{x+y+z+w+u+v}^{n=3}=\\underbrace{x+y+z+w+u+v}_{k=3}",204.40662],
  ["\\underbrace{f+g+h}_{k=3}",41.30658],
  ["\\overbrace{q+r+s}^{n=3}",38.74405],
  ["\\underbrace{x-y-z}_{j=2}",40.51144],
  ["\\overbrace{x-y+z}^{j=2}",40.51144],
  ["\\overbrace{A-C+E}",47.76509],
  ["\\underbrace{i+j+k}",38.10074],
  ["\\overbrace{i+i+i}",34.77966],
  ["\\underbrace{i+i+i}",34.77966],
  ["\\overbrace{j+j+j}",38.51575],
  ["\\underbrace{j+j+j}",38.51575],
  ["\\overbrace{1-2-3}",39.44432],
  ["\\underbrace{1-a+2}",39.7302],
  ["\\underbrace{u+v+w}",42.80312],
  ["\\underbrace{x+y+z+w+u+v}_{k=3}",95.5367],
];
const source=rows.map(([tex])=>'$$'+tex+'$$').join('\n\n');
await test(async(page,k,f,q)=>{
  await page.evaluate(text=>loadFile({name:'braces.md',text}),source);
  const check=async target=>{
    for(const size of [16,24,36,48]){
      const widths=await target.locator('math').evaluateAll(async (ms,px)=>{
        // At 48px a pair of six-term braces is wider than the paper.
        // Measure each unbroken formula instead of a wrapped line.
        for(const m of ms)m.style.cssText='white-space:nowrap;display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
        ms[0].getBoundingClientRect();await document.fonts.ready;
        const rect=node=>node.getBoundingClientRect(),pt=n=>n*10/px;
        return ms.map(m=>({
          width:pt(rect(m).width),
          marks:[...m.querySelectorAll('.rm-brace')].map(row=>{
            const stroke=CSS.supports('-moz-appearance:none')?row:row.querySelector('mtext');
            const paint=rect(stroke),base=rect(row.previousElementSibling);
            // The printable border extends by one rounded device pixel
            // beyond the clipping path. Compare its actual ink below.
            const border=parseFloat(getComputedStyle(stroke).borderTopWidth);
            return {width:pt(paint.width-base.width),rise:pt(paint.height),border:pt(border),
              center:pt((paint.left+paint.right-base.left-base.right)/2),
              shape:getComputedStyle(stroke).clipPath.split('(')[0]};
          })
        }));
      },size);
      assert.equal(widths.length,rows.length);
      widths.forEach(({width,marks},index)=>{
        const [tex,w]=rows[index];
        const detail=JSON.stringify({size,tex,w,width,marks});
        assert.ok(Math.abs(width-w)<.15,detail);
        assert.equal(marks.length,tex.match(/brace/g).length);
        for(const mark of marks){
          assert.ok(Math.abs(mark.width)<.15&&Math.abs(mark.center)<.1,detail);
          assert.ok(Math.abs(mark.rise-Math.max(5.5,mark.border))<.1,detail);
          assert.ok(['shape','polygon'].includes(mark.shape),detail);
        }
      });
    }
  };
  await check(q('#paper'));
  // A centered decoration can still paint on top of a letter. At 100px
  // per em, require three separate ink bands and a 5.48 pt cusp-to-cusp
  // brace between the label and the sum, including in Gecko.
  await page.emulateMedia({colorScheme:'light'});
  for(const index of [0,1]){
    await q('#paper math').nth(index).evaluate(m=>{
      const card=document.createElement('div');card.id='brace-proof';
      card.style.cssText='position:absolute;top:0;left:0;z-index:99999;background:white;display:flex;justify-content:center;align-items:center;width:480px;height:300px';
      const copy=m.cloneNode(true);
      copy.style.cssText='display:inline;display:inline math;font-size:100px;color:black;overflow:visible;margin:0;padding:0';
      card.append(copy);document.body.append(card);
    });
    const proof=q('#brace-proof'),png=await proof.screenshot({scale:'css'});
    const bands=await proof.evaluate(async(card,src)=>{
      card.remove();
      const img=new Image();img.src='data:image/png;base64,'+src;await img.decode();
      const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
      const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
      const pixels=ctx.getImageData(0,0,c.width,c.height).data,rows=[];
      for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
        if(pixels[4*(y*c.width+x)]>=190)continue;
        if(!rows.length||y>rows.at(-1)[1]+1)rows.push([y,y]);
        else rows.at(-1)[1]=y;
        break;
      }
      return rows;
    },png.toString('base64'));
    const detail=JSON.stringify({index,bands});
    assert.equal(bands.length,3,detail);
    assert.ok(Math.abs(bands[1][1]-bands[1][0]+1-55)<=2,detail);
    assert.ok(bands[1][0]-bands[0][1]>3&&bands[2][0]-bands[1][1]>3,detail);
  }
  const download=page.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await download).path(),'utf8');
  const output=await page.context().browser().newPage();
  try{await output.setContent(html);await check(output);}finally{await output.close();}
  assert.equal(await page.evaluate(()=>state.text),source);
});
console.log('TeX italic advances for sums and differences under horizontal braces in the editor and styled export');
