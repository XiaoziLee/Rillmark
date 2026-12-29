import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.outbox=[];
    window.ipc={postMessage:msg=>outbox.push(JSON.parse(msg))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=msg=>p.evaluate(msg=>rillNative(msg),msg);
  const show={type:'macFileInfo',documentId:4,hasPath:true,size:14,bom:true,modified:1700000000000};
  const box=q('#mac-file-info');
  await reply({type:'opened',documentId:4,name:'<b>试写</b>.md',text:'\ufeff甲\r\n乙\r末'});
  await reply({...show,documentId:3});assert.equal(await box.count(),0);
  await reply(show);
  assert.match(await box.innerText(),/带 BOM/);
  assert.match(await box.innerText(),/混合（CRLF、CR）/);
  assert.equal(await box.locator('b').count(),0);
  await k.press('Escape');
  await k.press('Control+/');
  await f.fill('新稿 🌿');
  await f.evaluate(el=>{el.focus();el.setSelectionRange(3,5,'backward')});
  await reply(show);
  assert.match(await box.innerText(),/未保存的修改/);
  await box.getByText('完成').click();
  assert.deepEqual(await f.evaluate(el=>[document.activeElement===el,el.selectionStart,el.selectionEnd,
    el.selectionDirection,el.value]),[true,3,5,'backward','新稿 🌿']);
  await reply(show);await box.getByText('字数统计').click();
  assert.ok(await q('#stats-panel').isVisible());await k.press('Escape');
  await reply({type:'opened',documentId:5,name:'长稿.md',large:true,text:'甲'.repeat(20000),size:3000000,page:0,offset:0,next:65536});
  await reply({...show,documentId:5,size:3000000});
  assert.match(await box.innerText(),/3,000,000 字节/);
  assert.doesNotMatch(await box.innerText(),/编辑区大小|换行符/);
  await reply({type:'opened',documentId:6,name:'另一篇.md',text:'保留'});
  assert.equal(await box.count(),0);
  assert.equal(await p.evaluate(()=>state.text),'保留');
  assert.ok(await p.evaluate(()=>!outbox.some(m=>m.op==='save'||m.op==='saveAs')));
},{width:520,height:530});
console.log('Mac file summary distinguishes saved bytes, unsaved source and large windows, retaining selection');
