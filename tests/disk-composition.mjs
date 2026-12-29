import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.clock.install();
  await p.addInitScript(()=>{
    window.sent=[];
    window.ipc={postMessage:text=>sent.push(JSON.parse(text))};
    localStorage.setItem('rillmark.autoSave','{"minutes":1}');
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const count=op=>p.evaluate(op=>sent.filter(m=>m.op===op).length,op);
  const last=op=>p.evaluate(op=>sent.filter(m=>m.op===op).at(-1),op);
  const file={type:'opened',name:'合稿.md',text:'',size:0,documentId:58};
  const tick=()=>p.clock.fastForward(4300);
  const warning=q('#disk-warning');
  await reply(file);await f.fill('原先草稿');
  await tick();
  const task=await last('checkDisk');assert.ok(task);
  // A foreground poll starts before the IME candidate window appears.
  await f.evaluate(n=>{
    n.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    n.value+='拼音中';
    n.dispatchEvent(new InputEvent('input',{inputType:'insertCompositionText',isComposing:true,bubbles:true}));
  });
  const drafts=await count('draft');
  await reply({...task,type:'diskCheck',status:'modified'});
  assert.equal(await warning.isVisible(),true);
  assert.equal(await q('dialog[open]').count(),0);
  assert.deepEqual(await f.evaluate(n=>[document.activeElement===n,n.value,composing,state.text]),
    [true,'原先草稿拼音中',true,'原先草稿']);
  assert.equal(await count('draft'),drafts);
  await tick();
  assert.equal(await count('checkDisk'),2);
  await reply({...await last('checkDisk'),type:'diskCheck',status:'missing'});
  assert.match(await warning.textContent(),/移动或删除/);
  await f.evaluate(n=>{
    n.value='原先草稿已选词';
    n.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'已选词'}));
  });
  assert.equal((await last('draft')).text,'原先草稿已选词');
  assert.equal(await f.inputValue(),'原先草稿已选词');
  await p.clock.fastForward(61000);
  assert.equal(await count('save'),0);
  await k.press('Control+s');
  await q('#disk-review').waitFor();
  assert.match(await q('#disk-title').innerText(),/移动或删除/);
  await k.press('Escape');
  const stale=await last('checkDisk');
  await reply({...file,documentId:59});
  await reply({...stale,type:'diskCheck',status:'modified'});
  assert.equal(await warning.isHidden(),true);
});
console.log('External changes detected during composition preserve IME state and flush only committed text OK');
