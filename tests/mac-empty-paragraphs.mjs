import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,pos=null)=>p.evaluate(({text,pos})=>{loadFile({name:'空段.md',text});draw(pos)},{text,pos});
  const empty=()=>p.evaluate(()=>blocks.filter(b=>b.start===b.end).map(b=>b.start));
  const at=async expected=>assert.deepEqual(await f.evaluate(el=>[active.start+el.selectionStart,
    el===document.activeElement]),[expected,true]);
  await open('光',1);
  for(let i=1;i<=3;i++){await k.press('Enter');await at(1+2*i)}
  assert.deepEqual(await empty(),[3,5,7]);
  await k.press('ArrowUp');await at(5);
  await k.press('ArrowUp');await at(3);
  await k.press('ArrowDown');await at(5);
  await k.insertText('影');
  assert.equal(await p.evaluate(()=>serialized()),'光\n\n\n\n影\n\n');
  await k.press('Meta+z');await at(5);
  assert.deepEqual(await empty(),[3,5,7]);
  await k.press('Meta+Shift+z');await at(6);
  await k.press('Escape');
  await q('#paper .block').nth(1).click();await at(3);
  await k.insertText('与');
  assert.equal(await p.evaluate(()=>serialized()),'光\n\n与\n\n影\n\n');
  const mixed='\ufeff\r\n\r\n### 开头\n\n\r\n\r\n尾段\r\n\r\n';
  await open(mixed,6);await k.press('ArrowUp');await at(0);
  assert.deepEqual(await empty(),[0,10,16]);
  await k.press('ArrowDown');await at(6);
  await k.press('ArrowDown');await at(10);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty,renderDocument().length]),[mixed,false,2]);
  await open('~~~\n\n\n\n~~~\n\n正文\n\n> 甲\n>\n> 乙\n');
  assert.deepEqual(await empty(),[]);
  await open('\n\n');assert.deepEqual(await empty(),[0,2]);
  await open('甲'+'\n'.repeat(8000)+'乙');
  assert.deepEqual(await empty().then(a=>[a.length,a[0],a.at(-1)]),[128,3,7999]);

  // A stream group ends after 32 blocks. An ordinary separator at that
  // boundary must not add a row. An extra paragraph must belong to one run.
  const before='正文一行。\n\n'.repeat(32),after='下一段。\n\n'.repeat(4000);
  await open(before+after,before.length);
  assert.ok(await p.evaluate(()=>state.dense));
  assert.deepEqual(await empty(),[]);
  await open(before+'\n\n'+after,before.length+2);
  assert.deepEqual(await empty(),[before.length]);
  await k.press('ArrowUp');await at(before.length);
  await k.insertText('新段');
  assert.equal(await p.evaluate(()=>serialized()),before+'新段\n\n'+after);
  await k.press('Meta+z');await at(before.length);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[before+'\n\n'+after,false]);
});
console.log('Mac extra Returns remain clickable and editable at the beginning, middle, end and across stream runs');
