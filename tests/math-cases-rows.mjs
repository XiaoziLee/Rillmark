import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

// TeX Live 2026, article 10pt + amsmath. Measure display hboxes with
// \\the\\wd0, \\the\\ht0, \\the\\dp0. The last column is the left brace
// height from the shipped page box (\\tracingoutput=1).
const reference=[
  [79.71378,11.50008,6.50009,18], [81.10268,17.50014,12.50015,30],
  [81.93599,24.09993,19.09991,42], [81.93599,31.2999,26.2999,54],
  [81.93599,38.50037,33.50037,72], [81.93599,45.69984,40.69984,84],
  [81.93599,52.89983,47.89981,96], [81.93599,60.0998,55.0998,114]
];
const text=reference.map((_,i)=>'$$f(x)=\\begin{cases}'+
  Array.from({length:i+1},(_,j)=>(j+1)+'&x='+j).join('\\\\')+'\\end{cases}$$').join('\n\n');
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'分段函数.md',text}),text);
  async function measure(root){
    for(const px of [16,24,32,48]){
      const data=await root.locator('math[display=block]').evaluateAll(async(ms,size)=>{
        const nodes=ms.map(m=>{
          m.style.cssText='display:inline;display:inline math;padding:0;overflow:visible;font-size:'+size+'px';
          return [m,m.appendChild(document.createElementNS(m.namespaceURI,'mspace'))];
        });
        ms[0].getBoundingClientRect();await document.fonts.ready;
        const rect=node=>node.getBoundingClientRect(),pt=x=>x*10/size;
        return nodes.map(([m,b])=>{
          const box=rect(m),base=rect(b).top,grid=rect(m.querySelector('mtable'));
          const brace=rect(m.querySelector(':is(.rm-cases,.rm-three-cases)>mpadded>mo'));
          b.remove();
          return [box.width,base-box.top,box.bottom-base,brace.height,grid.height,box.right-grid.right].map(pt);
        });
      },px);
      assert.equal(data.length,reference.length);
      reference.forEach(([w,h,d,span],i)=>{
        const [width,above,below,brace,rows,margin]=data[i];
        const msg=JSON.stringify({px,rows:i+1,measured:data[i]});
        assert.ok(Math.abs(width-w)<.13&&Math.abs(above-h)<.15&&Math.abs(below-d)<.15,msg);
        assert.ok(Math.abs(brace-span)<.55&&Math.abs(rows/(i+1)-14.4)<.06,msg);
        assert.ok(Math.abs(margin-1.2)<.035,msg);
      });
    }
  }
  await measure(q('#paper'));
  const saved=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const copy=await p.context().browser().newPage();
  try{await copy.setContent(await readFile(await (await saved).path(),'utf8'));await measure(copy)}
  finally{await copy.close()}
  assert.equal(await p.evaluate(()=>serialized()),text);
});
console.log('One to eight AMS cases rows at four sizes, left brace, right gap and baseline checked in reader and HTML');
