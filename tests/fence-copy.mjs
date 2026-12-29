import assert from 'node:assert/strict';
import {test} from './browser.mjs';

const header='  ~~~~  rust name=test\n',closing='\n ~~~~~ ';
const code='\n\n  let message = "<b>🪐</b>";  \n\t// **Markdown**\n~~~\n\n';
const source=header+code+closing;
await test(async(p,k,f,q)=>{
  const load=text=>p.evaluate(text=>loadFile({name:'copy.md',text}),text);
  const selected=()=>f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd));
  // Exercise the copy handler without replacing the user's real clipboard.
  await p.evaluate(()=>{
    document.execCommand=action=>{
      if(action!=='copy')return false;
      const clipboardData=new DataTransfer();
      const e=new ClipboardEvent('copy',{clipboardData,cancelable:true,bubbles:true});
      document.dispatchEvent(e);
      // Gecko replaces the constructor input. Read the transfer the handler actually wrote.
      const actual=e.clipboardData;
      window.data=Object.fromEntries(actual.types.map(t=>[t,actual.getData(t)]));
      return e.defaultPrevented;
    };
  });
  await load(source);
  await q('.fence-lines').click();
  await q('.fence-copy').click();
  assert.deepEqual(await p.evaluate(()=>data),{'text/plain':code});
  assert.equal(await f.count(),0);
  await q('.code pre code').click();
  await k.press('Control+a');
  assert.equal(await selected(),code);
  await k.insertText('changed');
  assert.equal(await f.inputValue(),header+'changed'+closing);
  await k.press('Meta+a');
  assert.equal(await selected(),'changed');
  await q('.fence-copy').click();
  assert.deepEqual(await p.evaluate(()=>data),{'text/plain':'changed'});
  assert.equal(await selected(),'changed');
  await k.press('Control+z');
  assert.equal(await f.inputValue(),source);
  assert.equal(await p.evaluate(()=>dirty),false);
  await k.press('Control+/');
  await k.press('ControlOrMeta+a');
  assert.equal(await selected(),source);
  await k.press('Control+/');
  await q('#view').click();
  await q('#readonly-mode').click();
  await q('.fence-copy').click();
  assert.deepEqual(await p.evaluate(()=>data),{'text/plain':code});
  assert.equal(await p.evaluate(()=>serialized()),source);
  await load('~~~js\n\n~~~');
  await q('.fence-copy').click();
  assert.match(await q('#toast').textContent(),/空/);
  assert.deepEqual(await p.evaluate(()=>data),{'text/plain':code});
  await load('\x60\x60\x60mermaid\nflowchart LR\nA-->B\n\x60\x60\x60');
  await q('.fence-copy').click();
  assert.deepEqual(await p.evaluate(()=>data),{'text/plain':'flowchart LR\nA-->B'});
  await load('~~~js\nconst incomplete=1;');
  assert.equal(await q('.fence-copy').count(),0);
  await q('.code pre code').click();
  await k.press('ControlOrMeta+a');
  assert.equal(await selected(),'~~~js\nconst incomplete=1;');
},{width:355,height:690});

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>window.ipc={postMessage:()=>{}});
  await p.reload();
  await q('body[data-ready]').waitFor();
  const selectAll=()=>p.evaluate(()=>rillNative({type:'menu',command:'select-all'}));
  await p.evaluate(text=>loadFile({name:'native.md',text}),source);
  await q('pre code').click();
  await selectAll();
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),code);
  await q('.fence-rename').click();
  const input=q('.fence-custom input');
  await input.fill('a language');
  await selectAll();
  assert.equal(await input.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'a language');
  await k.press('Escape');
  await q('#source').click();
  await selectAll();
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),source);
});
console.log('Fence body selection, plain clipboard, trailing blanks, read-only, raw and native menu fallback OK');
