import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {coldEdge} from './helpers/mac-cold-edge.mjs';

const table='| t | v |\n| --- | ---: |\n| 2 | 🌊\\|岸 |';
await test(async(p,k,f,q)=>{
  const cold=await coldEdge(p,q),cell=q('.grid-editor input:focus');
  const open=text=>p.evaluate(text=>loadFile({name:'Track.md',text}),text);
  const body=()=>p.evaluate(()=>[serialized(),dirty]);
  const last=async()=>{
    await k.press('Meta+End');
    await cell.waitFor();assert.equal(await cell.inputValue(),'🌊|岸');
    await cell.evaluate(el=>el.setSelectionRange(2,2));
  };
  const restored=async()=>{
    await cell.waitFor();
    assert.deepEqual(await cell.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),['🌊|岸',2,2]);
  };
  const leave=async()=>{
    await k.press('ArrowDown');
    assert.equal(await q('.grid-editor').count(),0);
    assert.deepEqual(await f.evaluate(el=>[el.value,document.activeElement===el]),['',true]);
  };
  for(const prefix of ['','正文。\n\n'.repeat(4100)]){
    for(const tail of ['','\r\n']){
      const text='\ufeff'+prefix+table.replaceAll('\n','\r\n')+tail;
      await open(text);await last();
      for(const key of ['ArrowUp','Backspace']){
        await leave();assert.deepEqual(await body(),[text,false]);
        await k.press(key);await restored();assert.deepEqual(await body(),[text,false]);
      }
      await leave();await k.insertText('方向🌙');
      const gap=prefix?'\n\n':'\r\n\r\n';
      const expected=text.slice(0,text.length-tail.length)+gap+'方向🌙'+tail;
      assert.deepEqual(await body(),[expected,true]);
      await k.press('Meta+z');await restored();assert.deepEqual(await body(),[text,false]);
      await k.press('Meta+Shift+z');assert.equal(await f.inputValue(),'方向🌙');
      await k.insertText('末');assert.deepEqual(await body(),[expected.replace('🌙','🌙末'),true]);
    }
  }
  const between='> Before\n\n'+table+'\n\n### After';
  await open(between);await q('#paper th').first().click();await k.press('ArrowUp');
  assert.equal(await f.inputValue(),'> Before');
  await q('#paper td').last().click();await k.press('ArrowDown');
  assert.deepEqual(await f.evaluate(el=>[el.value,el.selectionStart]),['### After',4]);
  assert.deepEqual(await body(),[between,false]);
  await open(table);await last();await leave();
  await k.type('cart');await k.press('Meta+z');await restored();
  assert.deepEqual(await body(),[table,false]);
  await k.press('Meta+Shift+z');await k.type('s');
  assert.deepEqual(await body(),[table+'\n\ncarts',true]);
  await open(table);await last();await leave();
  await k.press('Enter');assert.deepEqual(await body(),[table+'\n\n',true]);
  await k.press('Meta+z');await restored();assert.deepEqual(await body(),[table,false]);
  await open(table+'\n\n');await k.press('Meta+ArrowDown');
  assert.equal(await f.inputValue(),'');
  await k.insertText('After');assert.deepEqual(await body(),[table+'\n\nAfter',true]);
  const tail='### Last\n\n'+table+'\n';
  await cold(tail);await k.press('Meta+End');await p.waitForFunction(()=>indexReply&&!flow.reading);
  await p.evaluate(()=>indexReply());await cell.waitFor();
  await cell.evaluate(el=>el.setSelectionRange(2,2));
  await leave();assert.equal(await p.evaluate(()=>pageEdits.size),0);
  await k.type('end');
  const changed=()=>p.evaluate(()=>[pageEdits.size,pageEdits.get(39)?.text,dirty]);
  assert.deepEqual(await changed(),[1,tail+'\nend\n',true]);
  await k.press('Meta+z');await restored();assert.deepEqual(await changed(),[0,undefined,false]);
  await k.press('Meta+Shift+z');await p.waitForFunction(()=>active?.field?.value==='end');
  await k.insertText('末页');
  assert.deepEqual(await changed(),[1,tail+'\nend末页\n',true]);
});
console.log('Mac table edges reach neighboring blocks or a clean last paragraph with exact cell history in short and paged documents');
