// A single unbroken typing session. Every transition must commit the
// preceding block exactly once without moving text across paragraph breaks.
import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.ipc={postMessage:raw=>{
      const msg=JSON.parse(raw);
      if(msg.op==='save')window.snapshot=msg.text;
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,documentId)=>p.evaluate(({text,documentId})=>
    rillNative({type:'opened',name:'Tide.md',text,documentId}),{text,documentId});
  await open('',451);await f.focus();
  const enter=()=>k.press('Enter');
  const heading=async label=>{
    await k.type('### ');
    assert.ok(await q('.mac-structured h3').isVisible());
    await k.type(label);await enter();
    assert.equal(await q('#paper h3').last().textContent(),label);
    assert.equal(await f.inputValue(),'');
  };
  const quote=async(first,next)=>{
    await k.type('> ');
    const box=q('.mac-structured blockquote');
    assert.ok(await box.isVisible());
    const x=await box.evaluate(el=>el.getBoundingClientRect().left);
    await k.type(first);await enter();
    assert.equal(await box.evaluate(el=>el.getBoundingClientRect().left),x);
    if(next){await k.type(next);await enter()}
    await enter();assert.equal(await box.count(),0);
    assert.equal(await f.inputValue(),'');
  };
  await heading('Tide');
  await quote('Moon');
  await k.type('- [ ] ');
  assert.equal(await q('.mac-live-task').count(),1);
  await k.type('Measure');await enter();
  assert.equal(await q('.mac-live-task').count(),2);
  await enter();
  assert.equal(await f.inputValue(),'');
  await k.type('North');await enter();
  await heading('Return');
  await quote('Blue','Green');
  await k.type('End');
  const expected='### Tide\n\n> Moon\n\n- [ ] Measure\n\nNorth\n\n### Return\n\n> Blue\n>\n> Green\n\nEnd';
  assert.equal(await p.evaluate(()=>serialized()),expected);
  await k.press('Meta+s');
  const saved=await p.evaluate(()=>window.snapshot);
  assert.deepEqual(Buffer.from(saved),Buffer.from(expected));
  await p.evaluate(()=>rillNative({type:'saved',name:'Tide.md'}));
  await open(saved,452);
  assert.deepEqual(await q('#paper blockquote p').allTextContents(),['Moon','Blue','Green']);
  assert.deepEqual(await q('#paper h3').allTextContents(),['Tide','Return']);
  assert.equal(await q('#paper li input[type=checkbox]').count(),1);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[expected,false]);
},{width:430,height:780});
console.log('One Mac typing session carries headings, quotes, a task and prose through save and reopen');
