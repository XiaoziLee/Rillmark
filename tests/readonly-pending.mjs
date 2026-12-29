import {test} from './browser.mjs';
import assert from 'node:assert/strict';

// A pending selection owns committed input before it has any dirty pages.
// Entering read-only must not dispose of the field or its pending Save.
await test(async(p,k,f,q)=>{
  const toggle=async()=>{await q('#view').click();await q('#readonly-mode').click()};
  await p.evaluate(async()=>{
    const prefix='\ufeff首🌿',start=prefix+'始\r\n',tail='\r\n\r后文\n\n'+'尾'.repeat(720000);
    const fill='x'.repeat(6*65536-new TextEncoder().encode(start).length);
    const source=start+fill+'终点'+tail;
    await webOpen(new File([source],'等待输入.md'));
    await flow.jump({page:0,offset:1});
    const gate=new Promise(resolve=>window.readNow=resolve);
    const store=flow.store,read=store.fetch;
    store.fetch=async(...args)=>{
      if(!args[0]&&args[1]===4)await gate;
      return read(...args);
    };
    window.saved=[];
    downloadMarkdown=blob=>saved.push(blob);
    window.matches=async(value,blob=patchedWebDocument(browserFile,sortedPatches()))=>{
      const bytes=await blob.arrayBuffer();
      return new TextDecoder('utf-8',{ignoreBOM:true}).decode(bytes)===(value==null?source:prefix+value+tail);
    };
    streamSelection.select({page:6,offset:2},{page:0,offset:3});
  });
  await k.type('ABC');
  await k.insertText('书🌿');
  await k.press('Control+s');
  assert.ok(await p.evaluate(()=>streamInput.pending&&!dirty&&!saved.length));
  await p.evaluate(()=>{
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
  });
  await toggle();
  assert.deepEqual(await p.evaluate(()=>[state.readOnly,!!streamInput.pending,document.activeElement.id]),
    [false,true,'stream-selection']);
  assert.match(await q('#toast').textContent(),/等待选区输入/);
  await p.evaluate(()=>readNow());
  await p.waitForFunction(()=>dirty&&!streamInput.pending&&saved.length===1);
  assert.ok(await p.evaluate(()=>matches('ABC书🌿',saved[0])));
  await toggle();
  assert.ok(await p.evaluate(()=>state.readOnly&&!active));
  await k.insertText('不许写');await k.press('Backspace');
  assert.ok(await p.evaluate(()=>matches('ABC书🌿')));
  await toggle();
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!!streamSelection.current?.data);
  assert.ok(await p.evaluate(()=>matches(null)));
  await k.press('Control+Shift+z');
  assert.ok(await p.evaluate(()=>matches('ABC书🌿')));
  assert.equal(await p.evaluate(()=>saved.length),1);
  console.log('Delayed cross-window input and Save survive focus return and a read-only request');
});
