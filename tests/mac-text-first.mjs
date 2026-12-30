import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {coldEdge} from './helpers/mac-cold-edge.mjs';

// Freeze the two callbacks independently. Even if the host drains its queue
// in order, an unindexed jump should not put a prefix scan ahead of the text.
await test(async(p,k,f,q)=>{
  const open=await coldEdge(p,q);
  await open('### River\r\n\r\nLast word🌙');
  await p.waitForFunction(()=>flow.store&&!flow.reading&&!pageBusy);
  await p.evaluate(()=>{
    const send=ipc.postMessage;
    window.queue=[];
    ipc.postMessage=raw=>{
      const {op,first,count}=JSON.parse(raw);
      if(op==='readWindow'||op==='readIndex')queue.push({op,first,count,release:()=>send(raw)});
      else send(raw);
    };
    window.jump=flow.jump({page:39,offset:16},{page:39,offset:20});
  });
  await p.waitForFunction(()=>queue.length>=2);
  assert.deepEqual(await p.evaluate(()=>queue.slice(0,2).map(r=>[r.op,r.first,r.count])),
    [['readWindow',38,2],['readIndex',38,1]]);
  await p.evaluate(async()=>{queue[0].release();await jump;window.fieldAtJump=active.field});
  assert.ok(await p.evaluate(()=>active.block.kind==='context-pending'&&fieldAtJump===document.activeElement));
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'word');
  await k.insertText('山谷');
  await f.evaluate(el=>el.setSelectionRange(5,7,'backward'));
  await p.evaluate(()=>{queue[1].release();indexReply()});
  await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending'));
  assert.deepEqual(await p.evaluate(()=>[active.field===fieldAtJump,fieldAtJump===document.activeElement,
    fieldAtJump.value,fieldAtJump.selectionStart,fieldAtJump.selectionEnd,fieldAtJump.selectionDirection,
    !!paper.querySelector('h3'),dirty]),[true,true,'Last 山谷🌙',5,7,'backward',true,true]);
  await k.press('Meta+z');
  await p.waitForFunction(()=>!dirty);
  assert.ok(await p.evaluate(()=>!pageEdits.size&&state.text.endsWith('### River\n\nLast word🌙')));
});
