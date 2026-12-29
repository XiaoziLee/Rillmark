import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.clock.install();
  await p.addInitScript(()=>{
    window.sent=[];
    window.ipc={postMessage:text=>sent.push(JSON.parse(text))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const open=info=>p.evaluate(m=>rillNative(m),{type:'opened',name:'返回.md',size:0,text:'',documentId:7,...info});
  const last=()=>p.evaluate(()=>sent.filter(m=>m.op==='checkDisk').at(-1));
  const reply=async(status,checked)=>p.evaluate(m=>rillNative(m),{...await last(),type:'diskCheck',status,checked});
  const resume=async()=>{
    await p.evaluate(()=>{
      window.dispatchEvent(new Event('blur'));
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
    });
    await p.clock.fastForward(510);
  };
  const tick=()=>p.clock.fastForward(4100);
  const flag=q('#disk-warning');
  await open();await resume();
  assert.deepEqual(await last(),{op:'checkDisk',documentId:7,id:1});
  await reply('current');
  await f.fill('不要覆盖');await resume();
  assert.deepEqual(await last(),{op:'checkDisk',documentId:7,id:2,bases:[]});
  await reply('modified',0);
  assert.ok(await flag.isVisible());
  assert.equal(await q('#disk-review').count(),0);
  assert.ok(await f.evaluate(el=>document.activeElement===el));
  await resume();assert.equal((await last()).bases,undefined);
  await reply('current');assert.ok(await flag.isVisible());
  await tick();await reply('current');assert.ok(await flag.isVisible());
  await p.evaluate(()=>diskChanges.check(true));await reply('current',0);
  assert.ok(await flag.isHidden());assert.equal(await f.inputValue(),'不要覆盖');
  // While returning mid-composition, keep the pending byte check until
  // commit. The candidate itself never becomes a disk comparison base.
  await f.evaluate(el=>{
    el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    el.value+='拼音';
    el.dispatchEvent(new InputEvent('input',{inputType:'insertCompositionText',isComposing:true,bubbles:true}));
  });
  await resume();assert.equal((await last()).bases,undefined);await reply('current');
  await f.evaluate(el=>{
    el.value='不要覆盖正文';
    el.dispatchEvent(new CompositionEvent('compositionend',{data:'正文',bubbles:true}));
  });
  await tick();assert.deepEqual((await last()).bases,[]);
  await reply('current',0);assert.equal(await f.inputValue(),'不要覆盖正文');
  await tick();assert.equal((await last()).bases,undefined);await reply('current');
  const text='\ufeff开头\r\n\r\n'+'x'.repeat(65523);
  await open({text,documentId:8,large:true,offset:0,page:0,next:65536,size:48*65536});
  await k.press('Control+Home');await f.fill('未保存');
  await p.evaluate(()=>{
    for(let page=1;page<40;page++)pageEdits.set(page,{page,original:'远端'+page,text:'本地'+page});
  });
  await tick();
  const early=await last();
  assert.equal(early.bases,undefined);
  await resume();assert.deepEqual(await last(),early);
  await reply('current');await tick();
  const rows=(await last()).bases;
  assert.equal(rows.length,16);assert.deepEqual(rows[0],[0,text]);
  assert.ok(rows.slice(1).every(([page,s])=>s==='远端'+page));
  await reply('current',16);
  const middle=(await last()).bases;
  await reply('current',16);
  const end=(await last()).bases;
  assert.deepEqual([middle.length,end.length],[16,8]);
  assert.deepEqual([...rows,...middle,...end].map(([n])=>n),Array.from({length:40},(_,n)=>n));
  await reply('current',8);await tick();
  assert.equal((await last()).bases,undefined);
  await reply('current');
  // Beginning composition during an automatic series suspends further reads.
  await resume();const started=await last();
  await f.evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true})));
  await reply('current',16);assert.deepEqual(await last(),started);
  await f.evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true})));
  await tick();assert.deepEqual((await last()).bases,rows);
  await reply('current',16);await reply('current',16);
  assert.deepEqual((await last()).bases,end);
  await reply('modified',8);
  assert.ok(await flag.isVisible());
  assert.equal(await q('#disk-review').count(),0);
  assert.ok(await f.evaluate(el=>document.activeElement===el&&dirty&&pageEdits.get(39).text==='本地39'));
  await tick();
  assert.equal((await last()).bases,undefined);
  await reply('current');assert.ok(await flag.isVisible());
  await p.evaluate(()=>diskChanges.check(true));
  assert.deepEqual((await last()).bases.slice(0,8),end);
  await reply('current',16);await reply('current',16);await reply('current',8);
  assert.ok(await flag.isHidden());
  await open({documentId:9,recovered:true});
  await resume();await tick();
  assert.equal((await last()).documentId,8);
});
console.log('Returning to dirty work compares bounded saved originals once, silently, without clearing a pinned mismatch');
