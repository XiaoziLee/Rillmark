import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const source='开头 **重点** 与 *强调* 和 '+String.fromCharCode(96)+'代码'+String.fromCharCode(96)+'\n\n';
  const colors=async()=>{
    const data=await p.evaluate(()=>{
      if(!globalThis.CSS?.highlights||!globalThis.Highlight)return [];
      const names=['page-match','stream-span'];
      const nodes=[...paper.querySelectorAll('strong, em, code')];
      return nodes.flatMap(node=>names.map(name=>getComputedStyle(node,'::highlight('+name+')').backgroundColor));
    });
    return data.map(s=>!!s&&!['rgba(0, 0, 0, 0)','transparent'].includes(s));
  };
  await p.evaluate(text=>loadFile({name:'短稿.md',text}),source);
  assert.ok(!(await colors()).some(Boolean));
  await p.evaluate(async text=>webOpen(new File([text,'其他段落\n\n'.repeat(180000)],'虚拟长稿.md')),source);
  await q('#paper.continuous strong').waitFor();
  if(await p.evaluate(()=>!!globalThis.CSS?.highlights&&!!globalThis.Highlight)){
    // A rule only on the article depends on highlight inheritance, which
    // differs across engines. Check the actual nested text containers.
    assert.deepEqual(await colors(),Array(6).fill(true));
    await p.evaluate(()=>streamSelection.select({page:0,offset:5},{page:0,offset:7}));
    await p.waitForFunction(()=>CSS.highlights.has('stream-span'));
    assert.equal(await p.evaluate(()=>[...CSS.highlights.get('stream-span')][0].toString()),'重点');
  }
  await p.evaluate(text=>loadFile({name:'普通稿.md',text}),source);
  assert.ok(!(await colors()).some(Boolean));
  assert.ok(await p.evaluate(()=>!CSS.highlights?.has('stream-span')));
});
