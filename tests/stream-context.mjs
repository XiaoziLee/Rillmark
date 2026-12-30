import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async page => {
  const render = (text,meta=null,limit=40,last=true) => page.evaluate(({text,meta,limit,last}) => {
    const groups = call({op:'streamRanges',text,meta,first:!meta,limit,last}).ranges;
    return groups.map(range => {
      const fragment = streamContext(text,range,meta);
      const node = document.createElement('section');
      node.innerHTML = fragment?.html ?? call({
        op:'render',text:text.slice(range.start,range.end)
      }).map(b=>b.html).join('');
      if (node.querySelector('script,iframe,[onerror],[onload],[onclick]')) throw Error('Unsafe markup');
      return {
        kind:fragment?.kind ?? 'markdown',
        code:node.querySelector('code')?.textContent,
        language:node.querySelector('code')?.className,
        heading:node.querySelector('h1')?.textContent,
        math:!!node.querySelector('math'),
        label:node.querySelector('th')?.textContent,
        rows:[...node.querySelectorAll('tbody tr')].map(row=>row.cells[0].textContent)
      };
    });
  },{text,meta,limit,last});
  const literal = '# 不是标题\n~~~\n<script>window.bad=1</script>\n\n' + 'let a = "🌕";\n'.repeat(100);
  for (const carried of [true,false]) {
    const text = (carried ? '' : '~~~~rust\n') + literal + '~~~~\n# 正文\n';
    const meta = carried ? {fence:'~~~~',fenceLength:4,language:'rust'} : null;
    const runs = await render(text,meta);
    const code = runs.filter(r=>r.kind==='code');
    assert.ok(code.length>2);
    assert.ok(code.every(r=>r.language==='language-rust'));
    assert.equal(code.map(r=>r.code).join(''),literal);
    assert.deepEqual(runs.filter(r=>r.heading).map(r=>r.heading),['正文']);
  }
  const malicious = await render('<img onerror=alert(1)>\n', {
    fence:'~~~',language:'x" onerror="alert(1)'
  });
  assert.equal(malicious[0].code,'<img onerror=alert(1)>\n');
  assert.equal(malicious[0].language,'');
  const opener='~~~javascript';
  for(let at=1;at<=opener.length;at++){
    const meta={fencePrefix:opener.slice(0,at),continued:true};
    const source=opener.slice(at)+'\n'+literal.replace('\n~~~\n','\n~~\n')+'~~~\n# Back\n';
    const runs=await render(source,meta);
    const snippets=runs.filter(r=>r.kind==='code');
    assert.ok(snippets.length>2&&snippets.every(r=>r.language==='language-javascript'));
    assert.equal(snippets.map(r=>r.code).join(''),literal.replace('\n~~~\n','\n~~\n'));
    assert.equal(runs.at(-1).heading,'Back');
    assert.equal(await page.evaluate(({source,meta})=>{
      const {ranges}=call({op:'streamRanges',text:source,first:false,last:true,limit:40,meta});
      return ranges.filter(r=>r.carried).every(r=>{
        const {literal,html}=streamContext(source,r,meta);
        const node=document.createElement('section');node.innerHTML=html;
        return !literal.codeOrigin&&literal.prefix+node.textContent+literal.suffix===source.slice(r.start,r.end);
      });
    },{source,meta}),true);
  }
  for (const [head,end] of [['$$','$$'],['\\[','\\]']]) {
    const body = 'x^{2} + y\n\n# 仍在公式\n'.repeat(16);
    const runs = await render(body+end+'\n# 后文',{fence:head},40);
    assert.equal(runs.filter(r=>r.kind==='math').map(r=>r.code).join(''),body+end+'\n');
    assert.equal(runs.at(-1).heading,'后文');
    const next = await render(head+'\n'+body,null,40,false);
    assert.ok(next.every(r=>r.kind==='math' && !r.heading && !r.math));
    const complete = await render(head+'\nx^2\n'+end,null,40,false);
    assert.ok(complete[0].math);
  }
  const expected = Array.from({length:25},(_,i)=>'第'+i+'行');
  const header = '条目|内容\n:---|---:';
  const body = expected.map((s,i)=>s+'|'+(i===3?'<script>bad()</script>':'乙')).join('\n')+'\n';
  for (const carried of [true,false]) {
    const meta = carried ? {blockKind:'table',tableHead:header,continued:true} : null;
    const runs = await render((carried?'上一行余文':header)+'\n'+body+'\n# 后文',meta,55);
    const fragments=runs.filter(r=>r.kind==='table-fragment');
    assert.ok(fragments.length>=4);
    assert.ok(fragments.every(r=>r.label==='条目'));
    assert.deepEqual(fragments.flatMap(r=>r.rows),expected);
    if (carried) assert.equal(fragments[0].code,'上一行余文\n');
    assert.equal(runs.at(-1).heading,'后文');
  }
  const missing = await render('未完成|行\n',{blockKind:'table',tableHead:''});
  assert.equal(missing[0].code,'未完成|行\n');
});
console.log('Continuations keep code language, incomplete TeX source and table headers without duplicated rows');
