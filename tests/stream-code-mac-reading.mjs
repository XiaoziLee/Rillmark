import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCode,atSeam,source} from './helpers/mac-long-code.mjs';

await test(async(p,k,f,q)=>{
  await macCode(p,q);
  for(const [width,zoom] of [[1040,1],[380,1.25]]){
    await p.setViewportSize({width,height:700});
    await p.evaluate(async z=>{
      scrollPane.scrollTop=0;
      paper.style.setProperty('--document-scale',z);
      await settleCode();
    },zoom);
    await atSeam(p);
    const seam=()=>p.evaluate(()=>{
      const [a,b]=blocks.filter(b=>b.literal);
      const token=(block,i)=>Array.from(block.node.querySelectorAll('.syntax-keyword')).at(i);
      const first=token(b,0),line=parseFloat(getComputedStyle(first).lineHeight);
      const y=e=>e.getBoundingClientRect().top;
      const rowGap=y(token(a,-1))-y(token(a,-2));
      return {a:a.end,b:b.start,end:b.end,height:line,gap:y(first)-y(token(a,-1)),rowGap,
        y:y(first),wide:scrollPane.scrollWidth>scrollPane.clientWidth};
    });
    const before=await seam();
    assert.equal(before.a,before.b);
    assert.ok(Math.abs(before.gap-before.rowGap)<1,JSON.stringify(before));
    assert.equal(before.wide,false);
    const handle=q('.code-fragment summary').nth(1);
    await handle.hover();await handle.click();
    const menu=q('.code-fragment details[open] .fragment-tools');
    assert.ok(await menu.isVisible());
    assert.equal(await menu.getByText('复制整块代码').count(),1);
    assert.deepEqual(await seam(),before);
    await k.press('Escape');assert.equal(await menu.count(),0);
    await handle.focus();await k.press('Enter');
    await menu.getByText('选择此段').click();
    assert.equal(await f.evaluate(t=>t.value.slice(t.selectionStart,t.selectionEnd)),
      source.slice(before.b,before.end-1));
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[source,false]);
    await k.press('Escape');
  }
  await p.evaluate(()=>draw(state.text.indexOf('item2899')));
  await k.press('Escape');
  assert.equal(await q('.code-fragment>.fragment-tools').count(),1);
  assert.equal(await q('.code-fragment>.fragment-tools').getAttribute('data-label'),'javascript · 片段');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[source,false]);
},{width:1040,height:700});
console.log('A long Mac code block keeps normal row spacing across mounted sections, with tools reachable by mouse or keyboard');
