import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const text=['r','l','c'].map(a=>'$$\\begin{pmatrix*}['+a+']1&22\\\\333&4\\end{pmatrix*}$$').join('\n\n');
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'矩阵.md',text}),text);
  const measure=async target=>{
    const data=await target.locator('math mtable').evaluateAll(async tables=>{
      await document.fonts.ready;
      return tables.map(t=>{
        const [a,b,c,d]=[...t.querySelectorAll('mn')].map(x=>x.getBoundingClientRect());
        return [c.right-a.right,b.right-d.right,a.left-c.left,d.left-b.left];
      });
    });
    assert.equal(data.length,3);
    const [r,l,c]=data;
    assert.ok(Math.abs(r[0])<.5&&Math.abs(r[1])<.5&&r[2]>3,JSON.stringify(data));
    assert.ok(Math.abs(l[2])<.5&&Math.abs(l[3])<.5&&l[0]>3,JSON.stringify(data));
    assert.ok(Math.abs(c[0]-c[2])<.5&&Math.abs(c[1]-c[3])<.5,JSON.stringify(data));
  };
  await measure(q('#paper'));
  const saved=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const copy=await p.context().browser().newPage();
  try{
    await copy.setContent(await readFile(await (await saved).path(),'utf8'));
    await measure(copy);
  }finally{await copy.close()}
  assert.equal(await p.evaluate(()=>state.text),text);
});
console.log('Left, centered and right matrix columns in preview and exported HTML');
