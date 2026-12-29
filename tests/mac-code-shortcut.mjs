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
  for(const body of ['中文🪐','a`b','`包围`','a``b',' x ']){
    const text='前'+body+'后';
    await open(text,1,1+body.length);await f.evaluate(t=>t.setSelectionRange(1,t.value.length-1,'backward'));
    await k.press('Meta+Shift+Backquote');
    const marked=await source();assert.notEqual(marked,text);
    assert.equal(await selected(),body);
    await k.press('Meta+z');assert.equal(await source(),text);assert.equal(await selected(),body);
    assert.equal(await f.evaluate(t=>t.selectionDirection),'backward');
    await k.press('Meta+Shift+z');assert.equal(await source(),marked);assert.equal(await selected(),body);
    await menu('code');assert.equal(await source(),text);assert.equal(await selected(),body);
    await menu('code');await k.press('Escape');
    assert.equal(await q('#paper code').textContent(),body);
  }
  await open('前\n后',0,3);await menu('code');assert.equal(await source(),'前\n后');
  assert.equal(await p.evaluate(()=>dirty),false);
  await open('前后',1);await k.press('Meta+Shift+Backquote');
  // Check inline code in both the formatted view and Markdown source.
  assert.equal(await source(),'`前后`');assert.equal(await selected(),'');
  await k.insertText('原样');assert.equal(await source(),'`前原样后`');
  await k.press('Meta+z');assert.equal(await source(),'`前后`');
  await menu('code');assert.equal(await source(),'前后');
  assert.equal(await f.evaluate(t=>t.selectionStart),1);
  await open('前。 后',2);await k.press('Meta+Shift+Backquote');
  await k.insertText('原样');assert.equal(await source(),'前。`原样` 后');
  await open('~~~\ncode\n~~~',4,8);
  await k.press('Meta+Shift+Backquote');assert.equal(await source(),'~~~\ncode\n~~~');
});
