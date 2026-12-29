import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const source=':smile: 令 $\\alpha$*a*，α 是角。\\(\\sqrt[3]{x}\\) 后取 3 次根。'+
    ' $x_n$$x_n$ 尾 :woman_technologist: **目标**\r\n\r\n';
  await p.evaluate(async text=>{
    state.inline=true;
    await webOpen(new File([text,'后续内容\n\n'.repeat(180000)],'公式选区.md'));
  },source);
  await q('#paper.continuous p em').first().waitFor();
  const read=async (start,end)=>p.evaluate(([start,end])=>{
    const b=blocks.find(b=>b.node?.querySelector('em'));
    const r=streamHighlight.fragment(b,start,end);
    if(!r)return null;
    return [r.toString(),r.startContainer.parentElement.localName,r.getBoundingClientRect().width>0];
  },[start,end]);
  const a=source.indexOf('*a*')+1;
  assert.deepEqual(await read(a,a+1),['a','em',true]);
  for(const needle of ['α 是角','3 次根','目标']){
    const at=source.indexOf(needle);
    assert.equal((await read(at,at+needle.length))?.[0],needle);
  }
  const first=source.indexOf('$'),next=source.indexOf('\\(');
  assert.deepEqual((await read(first,first+8))?.slice(0,1),['α']);
  assert.equal((await read(first+2,first+3))?.[0],'α');
  assert.equal((await read(first,a+1))?.[0],'αa');
  assert.equal((await read(next,next+14))?.[0],'x3');
  const alias=source.indexOf(':woman_');
  assert.equal((await read(alias,source.indexOf(': ',alias)+1))?.[0],'👩‍💻');
  const hasHighlights=await p.evaluate(()=>!!globalThis.Highlight&&!!CSS.highlights);
  if(hasHighlights){
    const end=source.indexOf(' 次根')+3;
    await p.evaluate(([start,end])=>streamSelection.select({page:0,offset:end},{page:0,offset:start}),[a,end]);
    await p.waitForFunction(()=>CSS.highlights.has('stream-span')&&streamSelection.current?.data);
    const [shown,raw,direction]=await p.evaluate(()=>[
      [...CSS.highlights.get('stream-span')][0].toString(),
      streamSelection.current.data.text,streamSelection.current.span.direction
    ]);
    assert.deepEqual([shown,raw,direction],['a，α 是角。x3 后取 3 次根',source.slice(a,end),'backward']);
    await p.evaluate(()=>streamSelection.clear());
  }
  await q('#view').click();await q('#readonly-mode').click();
  await k.press('Control+f');
  const query=q('#page-search input[type=search]');
  await query.fill('3 次根');await query.press('Enter');
  await p.waitForFunction(()=>document.querySelector('#page-search output')?.textContent.includes('找到'));
  if(hasHighlights){
    await p.waitForFunction(()=>CSS.highlights.has('page-match'));
    assert.equal(await p.evaluate(()=>[...CSS.highlights.get('page-match')][0].toString()),'3 次根');
  }
  assert.ok(await p.evaluate(()=>state.readOnly&&!dirty&&!pageEdits.size&&!active));
});
console.log('Large-document ranges highlight adjacent prose, complete math atoms and read-only matches');
