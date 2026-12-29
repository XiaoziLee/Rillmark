import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f)=>{
  // The first two body lines straddle the first 64 KiB boundary.
  const prefix='~~~~rust\r\n';
  const after='  甲🪐\r\n乙\n\t丙\r\n';
  const before='\ufeff'+'x'.repeat(65536-3-4-Buffer.byteLength(prefix+'  甲🪐\r\n'))+'\r\n\r\n';
  const source=before+prefix+after+'let item = 0;\r\n'.repeat(153000)+'~~~~\r\n';
  await p.evaluate(async text=>{
    await webOpen(new File([text],'长代码.md'));
    await flow.jump({page:1,offset:0});
  },source);
  const original=await f.inputValue();
  assert.ok(original.startsWith('~~~~rust\n  甲🪐\n乙\n\t丙\n'));
  assert.ok(await p.evaluate(()=>active.block.kind==='code'&&!!active.block.literal));
  const a=original.indexOf('🪐'),b=original.indexOf('\t');
  const select=([start,end])=>f.evaluate((el,[s,t])=>el.setSelectionRange(s,t,'backward'),[start,end]);
  const selection=()=>f.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]);
  const check=async(expected,start,end)=>{
    assert.ok(await p.evaluate(text=>flow.store.pieces.map(p=>p.raw).join('').startsWith(text),before+prefix+expected));
    assert.deepEqual(await selection(),[start,end,'backward']);
  };
  const clean=async()=>{
    await p.waitForFunction(()=>!dirty&&!pageEdits.size);
    await check(after,a,b);
  };
  const indented=after.replace('  甲','      甲').replace('乙','    乙');
  await select([a,b]);
  await k.press('Tab');
  await check(indented,a+4,b+8);
  await k.press('Control+z');
  await clean();
  await k.press('Control+y');
  await p.waitForFunction(()=>dirty);
  await check(indented,a+4,b+8);
  await k.press('Shift+Tab');
  await clean();
  await k.press('Control+]');
  await check(indented,a+4,b+8);
  await k.press('Control+[');
  await clean();
  // Redo may have repartitioned the tail into the next fragment.
  const untouched=await f.inputValue();
  await select([1,1]);
  await k.press('Tab');
  assert.equal(await f.inputValue(),untouched);
  assert.equal(await p.evaluate(()=>dirty),false);
  await p.evaluate(()=>flow.jump({page:19,offset:3000},undefined,false));
  await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending')&&!!paper.querySelector('.code-fragment'));
  await p.evaluate(()=>flow.jump({page:19,offset:3000}));
  const distant=await f.inputValue();
  const at=distant.indexOf('\nlet item')+1;
  assert.ok(at>0&&distant.length<=4096);
  await select([at,at+3]);
  await k.press('Tab');
  assert.equal(await f.inputValue(),distant.slice(0,at)+'    '+distant.slice(at));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  assert.equal(await f.inputValue(),distant);
  assert.deepEqual(await selection(),[at,at+3,'backward']);
});

await test(async(p,k,f,q)=>{
  await p.evaluate(async()=>{
    const code='~~~rust\n'+'x'.repeat(18000)+'\n  tail();\n~~~\n';
    await webOpen(new File([code,'\nbody\n'.repeat(420000)],'长行.md'));
    await flow.jump({page:0,offset:7000});
  });
  assert.ok(await p.evaluate(()=>active.block.literal.continued));
  const before=await f.inputValue();
  await f.evaluate(el=>el.setSelectionRange(2,12));
  await k.press('Tab');
  assert.match(await q('#toast').textContent(),/行首/);
  assert.equal(await f.inputValue(),before);
  assert.equal(await p.evaluate(()=>dirty),false);
});

await test(async(p,k,f,q)=>{
  await p.evaluate(()=>localStorage.setItem('rillmark.fence',JSON.stringify({width:2,shiftTab:'autoIndent'})));
  await p.reload();
  await q('body[data-ready]').waitFor();
  await p.evaluate(async()=>{
    const text='  ~~~~rust\n  🪐\n  example\n'+'  more();\n'.repeat(2000)+'  ~~~~\n\n'+'body\n\n'.repeat(2700);
    await webOpen(new File([text],'密集代码.md'));
    await flow.jump({page:0,offset:text.indexOf('🪐')});
  });
  assert.ok(await p.evaluate(()=>state.dense&&!state.large&&active.block.literal.indent===2));
  const original=await f.inputValue();
  const pos=original.indexOf('🪐');
  await f.evaluate((el,at)=>el.setSelectionRange(at,at),pos);
  await k.press('Tab');
  assert.equal(await f.inputValue(),original.replace('🪐','  🪐'));
  await k.press('Shift+Tab');
  assert.match(await q('#toast').textContent(),/完整/);
  assert.equal(await f.inputValue(),original.replace('🪐','  🪐'));
  await k.press('Control+[');
  assert.equal(await f.inputValue(),original);
  await k.press('Control+[');
  assert.equal(await f.inputValue(),original);
  assert.equal(await p.evaluate(()=>dirty),false);
});
console.log('Fragment indentation protects markers, partial lines, mixed EOL, width, selection and undo');
