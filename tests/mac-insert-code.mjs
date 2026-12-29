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
  const text='开篇\n\n下文',ticks='\x60'.repeat(3);
  const content=(lang='',body='')=>'开篇\n\n'+ticks+lang+'\n'+body+'\n'+ticks+'\n\n下文';
  const at=()=>f.evaluate(t=>t.selectionStart);
  await open(text,0,1);
  await k.press('Meta+Alt+c');assert.equal(await source(),content());assert.equal(await at(),4);
  await q('.fence-settings').first().click();
  await q('#code-default').selectOption('rust');await q('#code-scope').selectOption('menu');
  await q('#code-options button[type=submit]').click();
  await q('#code-options').waitFor({state:'detached'});
  for(const run of [()=>k.press('Meta+Alt+c'),()=>menu('code-block'),
    ()=>f.dispatchEvent('keydown',{key:'ç',code:'KeyC',metaKey:true,altKey:true})]){
    await open(text,0,1);await run();
    assert.equal(await source(),content('rust'));assert.equal(await at(),8);
    await k.press('Meta+z');assert.equal(await source(),content());assert.equal(await at(),4);
    await k.press('Meta+z');assert.equal(await source(),text);assert.equal(await selected(),'开');
    await k.press('Meta+Shift+z');assert.equal(await at(),4);
    await k.press('Meta+Shift+z');assert.equal(await at(),8);
    await k.insertText('let n = 2;');assert.equal(await source(),content('rust','let n = 2;'));
    await k.press('Meta+Enter');assert.equal(await f.inputValue(),'下文');
  }
});
