import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const text=['pmatrix','matrix*','matrix','aligned','alignedat'].flatMap(name=>{
  const arg=name==='matrix*'?'[r]':name==='alignedat'?'{1}':'';
  return ['','[6pt]','[.4em]'].map(skip=>'$$\\begin{'+name+'}'+arg+'1&2\\\\'+skip+'3&4\\end{'+name+'}$$');
}).join('\n\n');
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'行距.md',text}),text);
  const measure=async target=>{
    const data=await target.locator('math mtable').evaluateAll(async tables=>{
      for(const table of tables)table.closest('math').style.fontSize='24px';
      tables[0].getBoundingClientRect();await document.fonts.ready;
      return tables.map(t=>{
        if(t.textContent!=='1234')throw Error(t.textContent);
        const [a,,b]=[...t.querySelectorAll('mn')].map(n=>n.getBoundingClientRect().top);
        return (b-a)/24;
      });
    });
    assert.equal(data.length,15);
    // A measured cell has no extra leading before a custom skip. Verify
    // the actual pitch as well as the difference from the compact grid.
    for(const start of [3,6]){
      for(const [i,pitch] of [1.2,1.8,1.6].entries())
        assert.ok(Math.abs(data[start+i]-pitch)<.02,JSON.stringify(data));
    }
    for(let i=0;i<data.length;i+=3){
      assert.ok(Math.abs(data[i+1]-data[i]-.6)<.05,JSON.stringify(data));
      assert.ok(Math.abs(data[i+2]-data[i]-.4)<.05,JSON.stringify(data));
    }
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
console.log('Explicit pt and em vertical gaps in matrices and aligned equations, including offline export');
