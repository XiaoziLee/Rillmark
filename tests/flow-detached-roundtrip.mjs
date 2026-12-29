import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// Keep an off-screen editor focused while unmounting its neighbours. Also
// straddle the 64 KiB UTF-8 anchor both inside a scalar and inside a cluster.
await test(async(p,k,f,q)=>{
  const family='👩‍👩‍👧‍👦',prefix='\ufeff'+'x'.repeat(4096)+family,cluster='👩🏽‍💻';
  const head=prefix+'a'.repeat(65536-6-Buffer.byteLength(prefix));
  const tail='末\r\n孤行\r单\n\r\n'+'段落🌏\r\n\n'.repeat(181000)+'终\r\n';
  const original=head+cluster+tail,insert='🌊新**稿**';
  const open=async buffer=>{
    const wait=p.waitForEvent('filechooser');
    await q('#open').click();
    await (await wait).setFiles({name:'跨区.md',mimeType:'text/markdown',buffer});
    await q('#paper.continuous .flow-run').first().waitFor();
    await k.press('Control+Home');
    await f.waitFor();
    await k.press('Control+/');
    await p.waitForFunction(()=>state.large&&state.raw&&!!active?.field);
  };
  const save=async expected=>{
    const wait=p.waitForEvent('download');
    await q('#save').click();
    const bytes=await readFile(await (await wait).path());
    assert.equal(bytes.length,Buffer.byteLength(expected));
    assert.ok(bytes.equals(Buffer.from(expected)),'every byte, including BOM, CRLF, single CR, LF and final newline');
    return bytes;
  };
  async function scroll(delta){
    await p.evaluate(async d=>{
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      scrollPane.scrollTop+=d;
    },delta);
    await p.waitForFunction(d=>{
      if(!active?.field||document.activeElement!==active.field)return false;
      const i=blocks.indexOf(active.block),box=active.field.getBoundingClientRect(),v=scrollPane.getBoundingClientRect();
      return d<0?box.top>=v.bottom&&blocks[i-1]?.end<active.start:
        box.bottom<=v.top&&blocks[i+1]?.start>active.end;
    },delta);
  }
  await open(Buffer.from(original));
  await f.evaluate(el=>el.setSelectionRange(el.value.length,el.value.length));
  await scroll(12000);
  await k.press('Delete');
  assert.ok(await p.evaluate(token=>pageEdits.size===1&&!pageEdits.get(0)?.text.includes(token),family));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size&&!!active?.field);

  await p.evaluate(offset=>flow.jump({page:1,offset}),cluster.length-2);
  assert.ok(await p.evaluate(token=>{
    const [a,b]=flow.store.pieces;
    return a.entry.next===65534&&b.entry.offset===65534&&a.raw.endsWith(token.slice(0,2))&&b.raw.startsWith(token.slice(2));
  },cluster));
  await scroll(-12000);
  await k.press('Backspace');
  assert.ok(await p.evaluate(()=>pageEdits.size===2&&pageEdits.get(0)?.text.endsWith('a')&&
    pageEdits.get(1)?.text.startsWith('末\r\n孤行\r单\n\r\n')));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size&&!!active?.field);
  await k.press('Control+y');
  await p.waitForFunction(()=>dirty&&pageEdits.size===2&&!!active?.field);
  await k.insertText(insert);
  const edited=head+insert+tail;
  const bytes=await save(edited);
  await p.reload();
  await q('body[data-ready]').waitFor();
  await open(bytes);
  await p.evaluate(()=>flow.jump({page:1,offset:1}));
  assert.ok(await p.evaluate(text=>!dirty&&state.text.includes(text),insert+'末\n孤行\n单\n\n'));
  await save(edited);
});
