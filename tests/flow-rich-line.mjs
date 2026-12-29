import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(20000);
  const part='开头 **示例 单词** 与中文输入响应。👩🏽‍💻 ';
  const line=part.repeat(4900);
  const tail='\r\n\r\n终章\r末行🌕\n'+'跨段保存\r\n'.repeat(180000)+'终';
  const raw='\ufeff'+line+tail;
  await p.evaluate(async text=>webOpen(new File([text],'混排长行.md')),raw);
  await q('#paper.continuous strong').first().waitFor();
  await p.evaluate(()=>draw(0));
  const first=await f.inputValue(),at=first.length;
  assert.ok(at>=1024&&at<1100,'only mount a short prefix of the long shaped paragraph');
  assert.equal(first,line.slice(0,at));
  assert.equal(first.at(-1),' ');
  const original=await p.evaluate(()=>call({op:'streamRanges',text:state.text,
    first:true,last:false,limit:4096}).ranges[0].end);
  assert.ok(original>3900);
  await k.press('Control+/');
  await p.waitForFunction(()=>state.raw&&active?.field);
  assert.equal(await f.inputValue(),line.slice(0,original),'source view keeps the original plan');
  await k.press('Control+/');
  await p.waitForFunction(()=>!state.raw&&active?.field);
  assert.equal(await f.inputValue(),first,'raw and rendered plans cannot share a cache entry');

  // The end of one displayed run is the start of the next editable run.
  await p.evaluate(at=>draw(at),at);
  assert.equal(await p.evaluate(()=>active.start),at);
  await k.press('Shift+ArrowLeft');
  const selected=()=>f.evaluate(el=>[el.value.slice(el.selectionStart,el.selectionEnd),el.selectionDirection]);
  assert.deepEqual(await selected(),[' ','backward']);
  await k.press('Delete');
  const change=line.slice(0,at-1)+line.slice(at);
  assert.ok(await p.evaluate(expected=>state.text.startsWith(expected),change.slice(0,1200)));
  const save=async expected=>{
    const download=p.waitForEvent('download');
    await q('#save').click();
    const bytes=await readFile(await (await download).path());
    assert.equal(bytes.length,Buffer.byteLength(expected));
    assert.ok(bytes.equals(Buffer.from(expected)),'full file including untouched BOM and mixed line endings');
  };
  await save('\ufeff'+change+tail);
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size&&!!active?.field);
  assert.deepEqual(await selected(),[' ','backward']);
  await save(raw);
  await k.press('Control+y');
  await p.waitForFunction(()=>dirty&&pageEdits.size===1&&!!active?.field);
  await k.insertText(' 新稿 ');
  await save('\ufeff'+line.slice(0,at-1)+' 新稿 '+line.slice(at)+tail);
});
console.log('Dense long paragraphs preserve rendered cuts, source mode, backward selection, undo and exact saved bytes');
