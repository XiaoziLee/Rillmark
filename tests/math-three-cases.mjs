import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article with amsmath. \setbox0=\hbox{$\displaystyle
// f(x)=\begin{cases} ... \end{cases}$}. With and without the assignment,
// \showbox0 gives 24.09993pt above and 19.09991pt below the baseline.
const branches=[
  "1&x>0\\\\0&x=0\\\\-1&x<0",
  "0&x<0\\\\x&0\\le x<1\\\\1&x\\ge1",
  "0&x<0\\\\x^2&0\\le x<1\\\\1&x\\ge1",
  "-x&x<0\\\\0&x=0\\\\x&x>0",
  "a&x<0\\\\b&x=0\\\\c&x>0",
  "x+1&x<-1\\\\0&-1\\le x\\le 1\\\\x-1&x>1",
  "0&t<0\\\\t^2&0\\le t<2\\\\4&t\\ge2",
  "0&n<0\\\\a_n&0\\le n<N\\\\1&n\\ge N",
  "x^2&x<0\\\\0&x=0\\\\x^3&x>0",
  "x_i&i=1\\\\x_j&i=2\\\\0&i>2",
];
const source=['f(x)=',''].flatMap(prefix=>branches.map(body=>
  '$$'+prefix+'\\begin{cases}'+body+'\\end{cases}$$')).join('\n\n');
await test(async (page,k,f,q)=>{
  await page.evaluate(text=>loadFile({name:'分段函数.md',text}),source);
  const measure=async target=>{
    for(const size of [16,24,32,48]){
      const rows=await target.locator('math').evaluateAll(async(ms,px)=>{
        const marker=m=>m.appendChild(document.createElementNS(m.namespaceURI,'mspace'));
        const data=ms.map(m=>{
          m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
          const group=m.querySelector('.rm-three-cases');
          if(!group)throw Error(m.outerHTML);
          return {group,y:marker(m),cells:[...group.querySelectorAll('mtd > mpadded')].map(marker)};
        });
        ms[0].getBoundingClientRect();
        await document.fonts.ready;
        const rect=node=>node.getBoundingClientRect(),pt=n=>n*10/px;
        return data.map(({group,y,cells})=>{
          const grid=rect(group.querySelector('mtable')),box=rect(group),baseline=rect(y).top;
          return {above:pt(baseline-box.top),below:pt(box.bottom-baseline),height:pt(grid.height),
            baselines:cells.map(n=>pt(rect(n).top-grid.top))};
        });
      },size);
      assert.equal(rows.length,branches.length*2);
      if(process.env.RILLMARK_MATH_METRICS)console.log(size,JSON.stringify(rows[0]));
      rows.forEach((row,i)=>{
        const msg=JSON.stringify({size,i,row});
        assert.ok(Math.abs(row.above-24.09993)<.12&&Math.abs(row.below-19.09991)<.12,msg);
        assert.ok(Math.abs(row.height-43.19984)<.12,msg);
        assert.equal(row.baselines.length,6);
        row.baselines.forEach((v,j)=>assert.ok(Math.abs(v-10.08-Math.floor(j/2)*14.4)<.12,msg));
      });
    }
  };
  await measure(q('#paper'));
  // Check the actual ink as well. A fixed MathML box alone can hide
  // an undersized extensible sign or rows painted off their baselines.
  await page.evaluate(()=>{
    const host=document.createElement('div'),m=document.querySelector('#paper math').cloneNode(true);
    host.id='cases-ink';
    host.style.cssText='position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;width:600px;height:280px;background:white;color:black';
    m.querySelector('.rm-three-cases > mpadded > mo').style.color='green';
    for(const d of m.querySelectorAll('mtd:first-child mn'))d.style.color='red';
    host.append(m);document.body.append(host);
  });
  const host=q('#cases-ink'),png=await host.screenshot({scale:'css',animations:'disabled'});
  if(process.env.RILLMARK_INK_DIR)await writeFile(process.env.RILLMARK_INK_DIR+'/cases-'+process.env.RILLMARK_ENGINE+'.png',png);
  const ink=await host.evaluate(async(el,url)=>{
    el.remove();
    const img=new Image();img.src=url;await img.decode();
    const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
    const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
    const data=ctx.getImageData(0,0,c.width,c.height).data,sign=[],digits=[];
    for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
      const i=4*(y*c.width+x),delta=data[i]-data[i+1];
      if(delta < -64)sign.push(y);
      if(delta > 64)digits.push(y);
    }
    const pt=v=>v*10/48;
    const starts=digits.filter((y,i)=>!i||y-digits[i-1]>3);
    return {brace:pt(sign.at(-1)-sign[0]+1),steps:starts.slice(1).map((y,i)=>pt(y-starts[i]))};
  },'data:image/png;base64,'+png.toString('base64'));
  if(process.env.RILLMARK_MATH_METRICS)console.log('ink',ink);
  assert.ok(Math.abs(ink.brace-42)<1&&ink.steps.length===2&&ink.steps.every(d=>Math.abs(d-14.4)<.5),JSON.stringify(ink));
  const download=page.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await download).path(),'utf8');
  const copy=await page.context().browser().newPage();
  try{await copy.setContent(html);await measure(copy);}finally{await copy.close();}
  assert.equal(await page.evaluate(()=>state.text),source);
});
console.log('Three-branch AMS cases, 20 displays at four sizes in live and exported pages');
