import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  await p.evaluate(async()=>{
    const invoke=call;
    window.calls=[];
    call=op=>{
      if(op.op==='streamRanges'&&op.limit===4096&&op.text===state.text)
        calls.push({first:op.first,last:op.last,meta:!!op.meta,length:op.text.length});
      return invoke(op);
    };
    const content='首段 **测量** e\u0301 👩🏽‍💻 '.repeat(140000);
    await webOpen(new File([content],'长单行.md'));
  });
  await q('.flow-run').first().waitFor();
  const count=()=>p.evaluate(()=>calls.length);
  const snapshot=await p.evaluate(()=>calls.at(-1));
  assert.ok(snapshot.first&&!snapshot.last&&!snapshot.meta&&snapshot.length>12000);
  const before=await count();
  await p.evaluate(()=>{draw(0);draw(100,11300,{keepRange:true});draw(0)});
  assert.equal(await count(),before,'clean first read and three activations need just one range scan');
  assert.ok((await f.inputValue()).startsWith('首段'));
  assert.ok((await f.inputValue()).length<=4096);
  await k.insertText('新');
  await p.evaluate(()=>draw(0));
  const changed=await count();
  assert.ok(changed>before);
  assert.ok((await f.inputValue()).startsWith('新首段'));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  await p.evaluate(()=>draw(0));
  assert.ok(await count()>changed);
  assert.ok((await f.inputValue()).startsWith('首段'));
  await p.evaluate(async()=>flow.jump({page:9,offset:444},undefined,false));
  await p.waitForFunction(()=>!flow.reading&&!paper.hasAttribute('data-context-pending'));
  const away=await count();
  await p.evaluate(()=>draw(0));
  assert.ok(await count()>away,'away from the first byte, preserve context-sensitive range scanning');
  assert.equal(await p.evaluate(()=>calls.at(-1).first),false);
  await k.press('Control+Home');
  await p.waitForFunction(()=>!flow.reading&&active?.field?.value.startsWith('首段'));
  assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size));
});
console.log('Reusing the initial range scan respects editing, undo, merged selections and distant contexts');
