import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// Hold the first Mac save while the writer toggles a task in another block.
// Verify bytes at the native message boundary, including the blank '>' line.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.outbox=[];
    window.ipc={postMessage:raw=>outbox.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const source='\ufeff### 光与影\r\n\r\n> 甲🌜\n>\r> > 灯光\r\n>\n> 返回 >\r\n\r\n- [ ] 保留原图\n- [ ] 调整亮度';
  const open=(text,id)=>p.evaluate(({text,id})=>rillNative({type:'opened',name:'混合引文.md',documentId:id,text}),{text,id});
  const check=(text,changed)=>p.evaluate(()=>[serialized(),dirty]).then(actual=>assert.deepEqual(actual,[text,changed]));
  const sent=async expected=>{
    const raw=await p.evaluate(()=>outbox.filter(m=>m.op==='save').at(-1)?.text);
    assert.deepEqual(Buffer.from(raw),Buffer.from(expected));
  };
  const menu=command=>p.evaluate(command=>rillNative({type:'menu',command}),command);
  const saved=()=>p.evaluate(()=>rillNative({type:'saved',name:'混合引文.md'}));
  await open(source,53);
  const lines=q('#paper blockquote p');
  const a=await lines.nth(1).boundingBox(),b=await lines.last().boundingBox();
  await p.mouse.click(b.x+75,(a.y+a.height+b.y)/2);
  await k.insertText('再');
  const first=source.replace('返回','再返回');
  await check(first,true);await menu('save');await sent(first);
  await q('li').last().click();
  await q('.mac-live-task').first().click();
  const second=first.replace('[ ]','[x]');
  await saved();await check(second,true);await sent(first);
  await menu('save');await sent(second);await saved();await check(second,false);
  await k.press('Meta+z');await check(first,true);
  await k.press('Meta+z');await check(source,true);
  await k.press('Meta+Shift+z');await check(first,true);
  await k.press('Meta+Shift+z');await check(second,false);
  await open(second,54);await check(second,false);
  assert.equal(await q('#paper blockquote blockquote').count(),1);
  assert.equal(await q('#paper blockquote p').last().textContent(),'再返回 >');
  assert.deepEqual(await q('li input').evaluateAll(all=>all.map(box=>box.checked)),[true,false]);
});
console.log('Mac quote clicks and late task edits preserve BOM and mixed endings across delayed saves, undo, redo and reopen');
