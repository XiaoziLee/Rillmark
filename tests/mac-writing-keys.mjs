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
  await open('编辑选区',2,4);await f.evaluate(t=>t.setSelectionRange(2,4,'backward'));
  const sheet=q('#guide .guide-page');
  await menu('help-keys');
  assert.equal(await sheet.locator('.mac-keys kbd').count(),25);
  assert.ok((await sheet.innerText()).includes('输入 $$ 后回车'));
  assert.match(await sheet.innerText(),/标题提升或降低一级/);
  for(const phrase of ['收起井号','光标处的词加粗','移除链接','智能 Tab']){
    assert.ok((await sheet.innerText()).includes(phrase));
  }
  for(const width of [840,400]){
    await p.setViewportSize({width,height:540});
    assert.ok(await sheet.evaluate(el=>el.scrollWidth<=el.clientWidth));
  }
  await k.press('Escape');assert.equal(await selected(),'选区');
  assert.equal(await f.evaluate(t=>t.selectionDirection),'backward');
  assert.equal(await source(),'编辑选区');
  await p.evaluate(()=>localStorage.setItem('rillmark.shortcuts.v1',JSON.stringify({bold:'Mod+Alt+KeyO'})));
  await p.reload();await q('body[data-ready]').waitFor();
  await k.press('F1');await q('#guide [data-page=keys]').click();
  assert.match(await sheet.innerText(),/已分配给自定义命令/);
  await k.press('Escape');
});
