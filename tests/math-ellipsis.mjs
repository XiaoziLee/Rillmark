import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// 10pt amsmath article. Width, height and depth from \setbox0 in TeX.
const rows=[
  ['a+\\cdots+b',45.68843,6.94444,0.83333],
  ['a+b+\\cdots+c',62.23813,6.94444,0.83333],
  ['\\underbrace{a+b+\\cdots+c}_{n}',62.23813,6.94444,15.0333],
  ['\\ldots',11.66661,1.05554,0],
  ['a,\\ldots,b',31.7996,6.94444,1.94444],
  ['\\cdots+x',29.60402,5.83333,0.83333],
  ['x\\cdots y',25.97673,4.44444,1.94444],
  ['x+\\dots+y',47.08775,5.83333,1.94444],
  ['a\\cdot\\cdots\\cdot b',35.6884,6.94444,0],
  ['\\sum_{i=1}^{n}i=1+2+\\cdots+n',97.22485,16.51393,12.79865],
  ['a \\cdots b \\cdots c',43.90483,6.94444,0]
];
await test(async(p,k,f,q)=>{
  const source=rows.map(([x])=>'$$'+x+'$$').join('\n\n');
  await p.evaluate(text=>loadFile({name:'dots.md',text}),source);
  const verify=async host=>{
    const data=await host.locator('math').evaluateAll(async maths=>{
      for(const math of maths)math.style.cssText='display:inline;display:inline math;font-size:24px;padding:0;overflow:visible';
      maths[0].getBoundingClientRect();
      await document.fonts.ready;
      return maths.map(m=>{
        const {width,height}=m.getBoundingClientRect();
        const dots=[...m.querySelectorAll('mo')].filter(o=>o.textContent==='·');
        return {width:width/2.4,height:height/2.4,dots:dots.map(o=>o.getBoundingClientRect().x)};
      });
    });
    assert.equal(data.length,rows.length);
    for(const [i,[tex,width,h,d]] of rows.entries()){
      const row=data[i];
      assert.ok(Math.abs(row.width/width-1)<.025&&Math.abs(row.height/(h+d)-1)<.06,
        JSON.stringify({tex,width,h,d,row}));
    }
    for(const {dots} of data){
      for(let i=0;i<dots.length;i+=3){
        const [a,b,c]=dots.slice(i,i+3);
        assert.ok(Math.abs(b-a-(c-b))<.15&&Math.abs((c-a)/48-4/9)<.01,JSON.stringify(dots));
      }
    }
  };
  await verify(q('#paper'));
  const save=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const copy=await p.context().browser().newPage();
  try{
    await copy.setContent(await readFile(await (await save).path(),'utf8'));
    await verify(copy);
  }finally{await copy.close()}
  assert.equal(await p.evaluate(()=>state.text),source);
});
console.log('LaTeX dot spacing in sums, products, labels and series survives offline export OK');
