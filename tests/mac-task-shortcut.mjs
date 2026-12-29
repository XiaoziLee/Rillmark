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
  const boxes=()=>q('.mac-live-task').evaluateAll(inputs=>inputs.map(box=>box.checked));
  const rows='测量🌙\n记录';
  for(const run of [()=>k.press('Meta+Alt+x'),()=>menu('tasks'),
      ()=>f.dispatchEvent('keydown',{key:'≈',code:'KeyX',metaKey:true,altKey:true})]){
    await open(rows,0,rows.length);await f.evaluate(t=>t.setSelectionRange(0,t.value.length,'backward'));
    await run();assert.equal(await source(),'- [ ] 测量🌙\n- [ ] 记录');
    assert.deepEqual(await boxes(),[false,false]);
    assert.deepEqual(await range(),['测量🌙\n- [ ] 记录','backward']);
    await k.press('Meta+z');assert.deepEqual(await range(),[rows,'backward']);
    await k.press('Meta+Shift+z');await run();assert.equal(await source(),rows);
  }
  await open('',0);await k.press('Meta+Alt+x');assert.deepEqual(await boxes(),[false]);
  await k.insertText('记录');await k.press('Enter');await k.insertText('复查');
  await k.press('Enter');await k.press('Enter');await k.insertText('完成');
  assert.equal(await source(),'- [ ] 记录\n- [ ] 复查\n\n完成');
  const code='```md\n- [x] 例子\n```';
  await open(code,12);await k.press('Meta+Alt+x');assert.equal(await source(),code);
  await open(rows,1);await f.dispatchEvent('compositionstart');await k.press('Meta+Alt+x');
  await f.dispatchEvent('compositionend');assert.equal(await source(),rows);
  await p.evaluate(()=>localStorage.setItem('rillmark.shortcuts.v1',JSON.stringify({bold:'Mod+Alt+KeyX'})));
  await p.reload();await q('body[data-ready]').waitFor();
  await open('自定义',0,3);await k.press('Meta+Alt+x');assert.equal(await source(),'**自定义**');
});
