import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,a,b=a)=>p.evaluate(({text,a,b})=>{
    loadFile({name:'试写.md',text});draw(a,b);
  },{text,a,b});
  const menu=command=>p.evaluate(command=>rillNative({type:'menu',command}),command);
  const source=()=>p.evaluate(()=>state.text);
  const range=()=>f.evaluate(t=>[t.value.slice(t.selectionStart,t.selectionEnd),t.selectionDirection]);
  const checks=()=>q('.mac-live-task').evaluateAll(list=>list.map(box=>box.checked));
  const rows='- [ ] 同名🌙\n  说明\n- [ ] 同名🌙\n  说明\n  末行\n- [x] 结束';
  const a=rows.indexOf('末行'),next=rows.replace('说明\n- [ ]','说明\n- [x]');
  for(const toggle of [()=>k.press('Control+x'),()=>menu('toggleTasks')]){
    await open(rows,a,a+2);await f.evaluate((t,a)=>t.setSelectionRange(a,a+2,'backward'),a);
    await toggle();assert.equal(await source(),next);
    assert.deepEqual(await checks(),[false,true,true]);
    assert.deepEqual(await range(),['末行','backward']);
    await k.press('Meta+z');assert.deepEqual(await range(),['末行','backward']);
    assert.equal(await source(),rows);await k.press('Meta+Shift+z');assert.equal(await source(),next);
    await k.insertText('附图');assert.equal(await source(),next.replace('末行','附图'));
  }
  await open('',0);await k.press('Meta+Alt+x');await k.insertText('核对');
  await k.press('Shift+Enter');await k.insertText('表格');await k.press('Control+x');await k.insertText('内容');
  assert.equal(await source(),'- [x] 核对\n  表格内容');
  await k.press('Enter');await k.insertText('公式');assert.deepEqual(await checks(),[true,false]);
  await f.dispatchEvent('compositionstart');await k.press('Control+x');await f.dispatchEvent('compositionend');
  assert.deepEqual(await checks(),[true,false]);
  await k.press('Control+x');assert.deepEqual(await checks(),[true,true]);
  await open('- [ ] 甲\n- [x] 乙\n- [ ] 丙',6,15);await k.press('Control+x');
  assert.equal(await source(),'- [x] 甲\n- [ ] 乙\n- [ ] 丙');
  await k.press('Escape');await q('li input[type=checkbox]').last().focus();await k.press('Control+x');
  assert.equal(await source(),'- [x] 甲\n- [ ] 乙\n- [x] 丙');
  await open('纯文本',0,3);await k.press('Control+x');assert.equal(await source(),'纯文本');
  assert.deepEqual((await range())[0],'纯文本');
});
