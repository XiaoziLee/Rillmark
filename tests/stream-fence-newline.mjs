import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f)=>{
  // The insertion splits braces on either side of a 64 KiB boundary.
  const line='  fn demo() {';
  const code='~~~~rust\r\n'+line;
  const before='\ufeff'+'x'.repeat(65536-3-4-Buffer.byteLength(code))+'\r\n\r\n';
  const source=before+code+'}\r\n'+'    let x = "{}";\n'.repeat(144000)+'~~~~\r\n';
  await p.evaluate(async text=>{
    await webOpen(new File([text],'代码换行.md'));
    await flow.jump({page:1,offset:0});
  },source);
  assert.ok(await p.evaluate(()=>active.block.literal?.prefix==='~~~~rust\n'));
  const caret=await f.evaluate(el=>el.selectionStart);
  const via=await f.inputValue();
  assert.equal(via.slice(caret-1,caret+1),'{}');
  await k.press('Enter');
  assert.equal((await f.inputValue()).slice(0,caret+12),via.slice(0,caret)+'\n      \n  }\n');
  assert.equal(await f.evaluate(el=>el.selectionStart),caret+7);
  assert.ok(await p.evaluate(raw=>flow.store.pieces.map(p=>p.raw).join('').startsWith(raw),
    before+code+'\r\n      \r\n  }\r\n    let x = "{}";\n'));
  await k.press('Control+z');
  await p.waitForFunction(()=>!pageEdits.size&&!dirty);
  assert.equal(await f.inputValue(),via);
  assert.equal(await f.evaluate(el=>el.selectionStart),caret);
  await p.evaluate(()=>flow.jump({page:20,offset:1856},undefined,false));
  await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending'));
  await p.evaluate(()=>flow.jump({page:20,offset:1856}));
  const middle=await f.inputValue();
  const pos=middle.indexOf('";\n',50)+2;
  assert.ok(pos>50);
  await f.evaluate((el,pos)=>el.setSelectionRange(pos,pos),pos);
  await k.press('Enter');
  assert.equal(await f.inputValue(),middle.slice(0,pos)+'\n    '+middle.slice(pos));
  assert.equal(await f.evaluate(el=>el.selectionStart),pos+5);
  await k.press('Control+z');
  await p.waitForFunction(()=>!pageEdits.size&&!dirty);
  assert.equal(await f.inputValue(),middle);
  await k.press('Shift+Enter');
  assert.equal(await f.inputValue(),middle.slice(0,pos)+'\n'+middle.slice(pos));
});
await test(async(p,k,f)=>{
  const source='~~~rust\n'+'x'.repeat(18000)+'\n    tail();\n~~~\n\n'+'after\n\n'.repeat(310000);
  await p.evaluate(async text=>{
    await webOpen(new File([text],'长行.md'));
    await flow.jump({page:0,offset:7000});
  },source);
  const before=await f.inputValue(),at=await f.evaluate(el=>el.selectionStart);
  assert.ok(await p.evaluate(()=>active.block.literal.continued));
  await k.press('Enter');
  assert.equal(await f.inputValue(),before.slice(0,at)+'\n'+before.slice(at));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  await p.evaluate(offset=>flow.jump({page:0,offset}),source.indexOf('tail();')+7);
  const tail=await f.inputValue();
  assert.ok(await p.evaluate(()=>active.block.literal.suffix.startsWith('~~~')));
  await f.evaluate(el=>{
    for(const flags of [{isComposing:true},{keyCode:229}]){
      el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true,...flags}));
    }
  });
  assert.equal(await f.inputValue(),tail);
  await k.press('Enter');
  assert.equal(await f.inputValue(),tail.replace('tail();','tail();\n    '));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  assert.equal(await f.inputValue(),tail);
});
console.log('Long code fragments retain indentation, seam-aware EOL and plain Shift+Enter');
