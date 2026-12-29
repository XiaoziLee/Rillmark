import {test} from './browser.mjs';
import {geckoInk} from './support/math-ink.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// \displaystyle samples measured by \setbox0 with 10pt amsmath.
const rows=[
  ['\\displaystyle\\sum_{\\substack{1\\leq i\\leq n\\\\1\\leq j\\leq m}}a_{ij}',41.2912,10.50006,21.4426],
  ['\\sum_{\\substack{i=1\\\\j>i}}a_{ij}',28.43983,10.50006,19.86768],
  ['\\sum_{\\substack{i,j\\in S\\\\i\\ne j}}a_{ij}',33.59518,10.50006,21.5533],
  ['\\prod_{\\substack{p\\mid n\\\\p\\text{ prime}}}\\frac{p}{p-1}',53.06747,11.07062,22.2561],
  ['\\lim_{\\substack{x\\to0\\\\x>0}}f(x)',37.62506,7.5,13.41542],
  ['\\sum_{\\substack{i=1\\\\j=2\\\\k=3}}a_{ijk}',32.96074,10.50006,25.74872],
  ['\\bigcup_{\\substack{1\\le i\\le n\\\\i\\ne j}}A_i',36.7547,10.50006,21.50542],
  ['\\sum_{\\substack{i\\in A\\\\j\\in B}}x_{ij}',29.9102,10.50006,20.64417],
  ['\\sum_{\\substack{u+v=n\\\\u,v\\ge0}}x^uy^v',48.82315,10.50006,20.51273],
  ['\\sum_{\\substack{i\\in I\\\\j\\in J}}^{\\substack{m+n\\\\k+\\ell}}c_{ij}',31.2154,24.49225,20.64417],
  ['\\sum_{\\substack{a\\\\b}}f',22.08336,10.50006,17.06165],
  ['\\sum_{\\substack{0\\le i<j\\le n\\\\i+j\\le m}}b_{ij}',47.22348,10.50006,21.50542]
];
await test(async(p,k,f,q)=>{
  const source=rows.map(([tex])=>'$$'+tex+'$$').join('\n\n');
  await p.evaluate(text=>loadFile({name:'substack.md',text}),source);
  const measure=async (root,px)=>{
    // The inline math rect on Firefox reports the surrounding text
    // line, even for a sum with limits on both sides. Measure the
    // visible top and bottom separately without changing script size.
    const ink=await geckoInk(root,px,96);
    const data=await root.locator('math').evaluateAll(async (maths,{px,ink})=>{
      for(const math of maths)math.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
      maths[0].getBoundingClientRect();await document.fonts.ready;
      return maths.map((m,i)=>{
        const box=n=>n.getBoundingClientRect(),center=n=>box(n).x+box(n).width/2;
        const tables=[...m.querySelectorAll('mtable[scriptlevel="1"]')];
        const gap=Math.min(...tables.flatMap(table=>[...table.children].slice(1).map(row=>
          box(row.firstChild.firstChild).top-box(row.previousElementSibling.firstChild.firstChild).bottom)));
        const offset=Math.max(...tables.map(t=>Math.abs(center(t)-center(t.parentElement.firstChild))));
        const height=ink.length ? ink[i].above+ink[i].below : box(m).height*10/px;
        return {px,offset,gap,width:box(m).width*10/px,height,limits:tables.length};
      });
    },{px,ink});
    assert.equal(data.length,rows.length);
    for(const [i,[tex,w,h,d]] of rows.entries()){
      const record=data[i];
      assert.ok(record.offset<1&&record.gap>.25&&Math.abs(record.width/w-1)<.055&&
        Math.abs(record.height/(h+d)-1)<.06,JSON.stringify({tex,w,h,d,record}));
      assert.equal(record.limits,tex.split('\\substack').length-1);
    }
  };
  const verify=async root=>{
    const sizes=process.env.RILLMARK_ENGINE==='firefox' ? [16,24,36,48] : [24];
    for(const px of sizes)await measure(root,px);
  };
  await verify(q('#paper'));
  const download=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const copy=await p.context().browser().newPage();
  try{
    await copy.setContent(await readFile(await (await download).path(),'utf8'));
    await verify(copy);
  }finally{await copy.close()}
  assert.equal(await p.evaluate(()=>state.text),source);
});
console.log('Multi-line sum, product, union and named limits vs 12 LaTeX samples in the editor and offline HTML OK');
