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
  const rows='- 甲\n- [x] 乙\n  重测🌔\n  - 子项\n- 丙';
  const moved='- 甲\n  - [x] 乙\n    重测🌔\n    - 子项\n- 丙';
  const a=rows.indexOf('重测'),b=a+'重测🌔'.length;
  for(const [indent,outdent] of [['Meta+]','Meta+['],['Tab','Shift+Tab']]){
    await open(rows,a,b);await f.evaluate((t,[a,b])=>t.setSelectionRange(a,b,'backward'),[a,b]);
    await k.press(indent);assert.equal(await source(),moved);
    assert.deepEqual(await range(),['重测🌔','backward']);
    await k.press('Meta+z');assert.equal(await source(),rows);assert.deepEqual(await range(),['重测🌔','backward']);
    await k.press('Meta+Shift+z');assert.equal(await source(),moved);
    await k.press(outdent);assert.equal(await source(),rows);assert.deepEqual(await range(),['重测🌔','backward']);
    await k.press(indent);await k.press('Control+x');assert.equal(await source(),moved.replace('[x]','[ ]'));
  }
  await open('- 甲\n- 乙',7);await k.press('Meta+]');await k.insertText('丙');
  assert.equal(await source(),'- 甲\n  - 乙丙');
  await k.press('Meta+[');assert.equal(await source(),'- 甲\n- 乙丙');
  await f.dispatchEvent('compositionstart');await k.press('Meta+]');await f.dispatchEvent('compositionend');
  assert.equal(await source(),'- 甲\n- 乙丙');
  await open('- 开头',4);await k.press('Meta+]');assert.equal(await p.evaluate(()=>dirty),false);
  await open('正文',1);await k.press('Meta+]');assert.equal(await source(),'正文');
  await menu('insert-table');await q('#new-table').waitFor();await k.press('Meta+]');
  await k.press('Escape');assert.equal(await source(),'正文');
});
