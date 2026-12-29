import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,key,field,q)=>{
  await p.addInitScript(()=>{window.ipc={postMessage(){}};window.__rillMac=true});
  await p.reload();await q('body[data-ready]').waitFor();
  const md='\ufeff上文\r\n\r\n~~~rust\r\nlet s = "🪐汉字";\r\n~~~\r\n\r\n下文';
  await p.evaluate(text=>rillNative({type:'opened',documentId:5,name:'代码.md',text}),md);
  await q('pre code').click();
  await field.evaluate(el=>{
    const i=el.value.indexOf('🪐');
    el.setSelectionRange(i,i+4,'backward');
  });
  const range=()=>field.evaluate(el=>[el.value.slice(el.selectionStart,el.selectionEnd),el.selectionDirection,
    el===document.activeElement,serialized()]);
  const expected=lang=>['🪐汉字','backward',true,md.replace('rust',lang)];
  await q('.fence-language').selectOption('javascript');
  assert.deepEqual(await range(),expected('javascript'));
  await key.press('Meta+z');assert.deepEqual(await range(),expected('rust'));
  await key.press('Meta+Shift+z');assert.deepEqual(await range(),expected('javascript'));
  await q('.fence-rename').click();await q('.fence-custom input').fill('mylang');
  await key.press('Enter');assert.deepEqual(await range(),expected('mylang'));
  await key.press('Meta+Enter');assert.equal(await field.inputValue(),'下文');
});
console.log('Changing a Mac code language preserves a backward Unicode selection through undo and redo');
