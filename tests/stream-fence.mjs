import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

await test(async p=>{
  const results=await p.evaluate(()=>{
    const plan=(text,last=true,meta)=>{
      const ranges=call({op:'streamRanges',text,first:!meta,last,meta,limit:4096}).ranges;
      const groups=foldStreamBlocks(ranges,text,{last});
      if(groups.map(r=>text.slice(r.start,r.end)).join('')!==text)throw Error('lost source');
      return groups;
    };
    const merged=text=>plan(text).filter(r=>!r.partial).length===1;
    const fence=size=>'~~~~rust\n'.padEnd(size-6,'x')+'\n~~~~~';
    const nested='~~~mermaid\ngraph LR\nA --> B\n~~~';
    const meta={fence:'~~~~',language:'rust',fenceLength:4};
    const r=plan(nested,false,meta)[0];
    return [
      !!completeFence('~~~\n'),!!completeFence('~~~\n~~~'),
      ...[4097,16384,16385].map(n=>merged(fence(n))),
      merged('~~~js\n'+'let x=0;\n'.repeat(514)+'~~~'),
      merged(fence(7000).slice(0,-2)),
      plan(fence(7000),false).every(r=>r.partial),
      streamContext(nested,r,meta,false).kind,
      plan('~~~rust\n'+'x'.repeat(5000)+'\n~~~\n\n# following').map(r=>r.kind)
    ];
  });
  assert.deepEqual(results,[false,true,true,true,false,false,false,true,'code-fragment',['code','markdown']]);
});

await test(async(p,k,f,q)=>{
  const dos=s=>s.replaceAll('\n','\r\n');
  const line='let message = "'+'x'.repeat(6000);
  const start='~~~~rust\n# fake title\n~~~\n'+line;
  const code=start+'🌏";\nlet final_line = 42;\n~~~~~';
  const before='\ufeff'+'a'.repeat(65536-3-4-Buffer.byteLength(dos(start))-1)+'\r\n\r\n';
  const source=before+dos(code)+'\r\n\r\nAfter\n\n'+'tail\n\n'.repeat(360000);
  await p.evaluate(async text=>{
    await webOpen(new File([text],'跨页代码.md'));
    await flow.jump({page:1,offset:1},undefined,false);
  },source);
  await q('#paper .fence-tools').waitFor();
  const body=code.split('\n').slice(1,-1).join('\n')+'\n';
  assert.equal(await q('#paper pre code.language-rust').textContent(),body);
  assert.equal(await q('#paper h1').count(),0);
  assert.equal(await q('.fence-language').inputValue(),'rust');
  await q('.fence-lines').click();
  assert.equal(await q('.fence-gutter').textContent(),'1\n2\n3\n4');
  await q('#paper pre code').click();
  assert.equal(await f.inputValue(),code);
  await f.evaluate((field,at)=>field.setSelectionRange(at,at+2),code.indexOf('🌏'));
  await k.insertText('新🌕');
  await k.press('Escape');
  assert.equal(await q('#paper pre code').textContent(),body.replace('🌏','新🌕'));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&pageEdits.size===0);
  await k.press('Escape');
  assert.equal(await q('#paper pre code').textContent(),body);
  await k.press('Control+y');
  await p.waitForFunction(()=>state.text.includes('新🌕'));
  await k.press('Escape');
  const download=p.waitForEvent('download');
  await q('#save').click();
  const data=await readFile(await (await download).path());
  assert.ok(data.equals(Buffer.from(source.replace('🌏','新🌕'))));
  assert.ok(await p.evaluate(()=>flow.store.pieces.length<=3&&paper.querySelectorAll('.flow-run').length<12));
});
console.log('bounded whole code fences, partial and nested examples, seam edits and exact download OK');
