import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const examples=[
    ['**跨界🌏加粗**','strong','跨界🌏加粗'],
    ['__下划线__','strong','下划线'],
    ['~~旧稿~~','del','旧稿'],
    ['\x60x < y\x60','code','x < y'],
    ['[读者](https://example.org/path)','a','读者']
  ];
  const results=await p.evaluate(list=>list.map(([token,tag])=>{
    const text='字'.repeat(4091)+' '+token+' 后文';
    const {ranges}=call({op:'streamRanges',text,first:true,last:true,limit:4096});
    if(ranges.some(r=>r.end-r.start>4096))throw Error('unbounded inline run');
    const box=document.createElement('section');
    box.innerHTML=streamContext(text,ranges[1],null)?.html||'';
    return box.querySelector(tag)?.textContent;
  }),examples);
  assert.deepEqual(results,examples.map(e=>e[2]));
  const marker=examples[0][0];
  // The first Chinese scalar straddles the 64 KiB disk seam, while the
  // ** delimiters would otherwise belong to two different display runs.
  const source='x'.repeat(65532)+' '+marker+' '+('y'.repeat(3*1024*1024));
  await p.evaluate(async text=>{
    await webOpen(new File([text],'长行.md'));
    await flow.jump({page:1,offset:1},undefined,false);
  },source);
  const strong=q('#paper strong').first();
  assert.equal(await strong.textContent(),examples[0][2]);
  const point=await strong.evaluate(el=>{
    el.scrollIntoView({block:'center'});
    const range=document.createRange();
    range.setStart(el.firstChild,1);range.setEnd(el.firstChild,2);
    const box=range.getBoundingClientRect();
    return {x:box.left+1,y:box.top+box.height/2};
  });
  await p.mouse.click(point.x,point.y);
  assert.ok(await f.evaluate(el=>el.value[el.selectionStart]==='界'&&el.value.length<=4096));
  await k.insertText('越');
  await k.press('Escape');
  assert.equal(await strong.textContent(),'跨越界🌏加粗');
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  await k.press('Control+y');
  await p.waitForFunction(()=>state.text.includes('跨越界'));
  const download=p.waitForEvent('download');
  await q('#save').click();
  const bytes=await readFile(await (await download).path());
  assert.ok(bytes.equals(Buffer.from(source.replace('跨界','跨越界'))));
  assert.ok(await p.evaluate(()=>flow.store.pieces.length<=3&&paper.querySelectorAll('.flow-run').length<12));
});
console.log('oversized physical lines preserve short inline spans, source selections and exact seam edits');
