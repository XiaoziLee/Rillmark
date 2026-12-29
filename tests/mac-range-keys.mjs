import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,a,b=a)=>p.evaluate(({text,a,b})=>{
    loadFile({name:'范围.md',text});draw(a,b);
  },{text,a,b});
  const selected=()=>f.evaluate(t=>t.value.slice(t.selectionStart,t.selectionEnd));
  const menu=command=>p.evaluate(command=>rillNative({type:'menu',command}),command);
  const source=()=>p.evaluate(()=>state.text);
  for(const [text,caret,word] of [
    ['编辑文稿，第二句。',1,'编辑'],['### 甲 **light** 乙',10,'light'],['eat 👩‍💻 now',6,'👩‍💻']
  ]){
    await open(text,caret);
    await k.press('Meta+d');assert.equal(await selected(),word);
    await open(text,caret);
    await menu('select-word');assert.equal(await selected(),word);
    assert.equal(await source(),text);
  }
  const nested='前 **句 _里_** 后';
  await open(nested,7);
  await k.press('Meta+e');assert.equal(await selected(),'_里_');
  await k.press('Meta+e');assert.equal(await selected(),'**句 _里_**');
  await open(nested,7);
  await menu('select-cell');assert.equal(await selected(),'_里_');
  await f.dispatchEvent('compositionstart');
  await k.press('Meta+d');await menu('select-cell');
  assert.equal(await selected(),'_里_');
  await f.dispatchEvent('compositionend');
  await k.press('F7');await q('#edit-panel').waitFor();
  await menu('select-word');await k.press('Escape');
  assert.equal(await selected(),'_里_');
  assert.equal(await source(),nested);
  await open('**光速**',3);await k.press('Meta+d');
  await k.insertText('时速');assert.equal(await source(),'**时速**');
  await k.press('Meta+z');assert.equal(await source(),'**光速**');
  assert.equal(await selected(),'光速');
  await open('| 光速 | 时间 |\n|---|---|\n| 甲 | 乙 |',0);
  const cell=q('.grid-editor input').first();await cell.focus();
  await cell.evaluate(t=>t.setSelectionRange(1,1));
  await menu('select-cell');
  assert.ok(await cell.evaluate(t=>t.value.length>0&&t.selectionStart===0&&t.selectionEnd===t.value.length));
});
