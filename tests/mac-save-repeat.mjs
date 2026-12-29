import {test} from './browser.mjs';
import {startPreedit} from './helpers/preedit.mjs';
import assert from 'node:assert/strict';

// Hold native replies across separate Cmd-S gestures. The Markdown visible
// at the last explicit save is the next write, even if typing has continued.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.writes=[];
    window.ipc={postMessage:raw=>{
      const m=JSON.parse(raw);
      if(m.op==='save'||m.op==='saveAs')writes.push(m);
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const base='\ufeff山\r\n\r\n雨\n\n风\r';
  const bytes=s=>base.replace('山','山'+s);
  const command=data=>p.evaluate(data=>rillNative(data),data);
  const fresh=async id=>{
    await command({type:'opened',documentId:id,name:'短文.md',text:base,size:Buffer.byteLength(base),writeTickets:true});
    await p.evaluate(()=>{writes.length=0;draw(1)});
  };
  const sent=()=>p.evaluate(()=>writes);
  const success=async i=>{
    const {writeTicket}=(await sent())[i];
    return command({type:'saved',writeTicket,name:'短文.md'});
  };
  const save=()=>k.press('Meta+s');
  const texts=async(...expected)=>assert.deepEqual((await sent()).map(m=>m.text),expected.map(bytes));
  const stateOf=()=>p.evaluate(()=>[dirty,!!pendingSave,serialized(),active.field===document.activeElement]);
  await fresh(1);
  await k.insertText('月');await save();
  await k.insertText('明');await save();
  await k.insertText('🌙');
  await texts('月');
  await success(0);
  await texts('月','月明');
  const [one,two]=await sent();
  assert.ok(two.writeTicket>one.writeTicket&&two.documentId===1&&two.op==='save');
  await success(0);
  assert.deepEqual(await stateOf(),[true,true,bytes('月明🌙'),true],'ignore duplicate reply');
  await success(1);
  assert.deepEqual(await stateOf(),[true,false,bytes('月明🌙'),true]);
  assert.match(await q('#toast').textContent(),/后续输入仍未保存/);
  await k.press('Meta+z');
  assert.deepEqual(await stateOf(),[false,false,bytes('月明'),true],'undo lands on second save');
  await k.press('Meta+Shift+z');
  assert.deepEqual(await stateOf(),[true,false,bytes('月明🌙'),true]);

  // Coalesce repeats, including a manual request behind a timed save.
  await fresh(2);await k.insertText('甲');
  await p.evaluate(()=>saveFile(false,true));
  await k.insertText('乙');await save();
  await k.insertText('丙');await command({type:'menu',command:'save'});
  await save();await success(0);await save();await success(1);
  await texts('甲','甲乙丙');
  assert.deepEqual(await stateOf(),[false,false,bytes('甲乙丙'),true]);

  // Undo before the reply must also be capturable as a save point.
  await fresh(3);await k.insertText('林');await save();
  await k.insertText('水');await save();await k.press('Meta+z');
  await save();await success(0);
  await texts('林');
  assert.deepEqual(await stateOf(),[false,false,bytes('林'),true]);

  await fresh(4);await k.insertText('日');await save();
  const ime=await startPreedit(p);
  await ime.compose('x');await save();await ime.commit('雪');
  await p.waitForFunction(()=>!composing&&!!pendingSave?.next);
  await k.insertText('光');await success(0);await success(1);
  await texts('日','日雪');
  assert.deepEqual(await stateOf(),[true,false,bytes('日雪光'),true]);

  await fresh(5);await k.insertText('河');await save();
  await k.insertText('岸');await save();
  await command({type:'error',writeTicket:(await sent())[0].writeTicket,message:'原文件已变化'});
  await texts('河');
  assert.deepEqual(await stateOf(),[true,false,bytes('河岸'),true]);
  assert.match(await q('#toast').textContent(),/原文件已变化/);
  await fresh(6);await k.insertText('路');await save();await success(0);
  await texts('路');
  assert.deepEqual(await stateOf(),[false,false,bytes('路'),true]);
});
console.log('Mac repeated saves retain the last requested bytes, marked text, undo boundaries and failed-write isolation');
