import assert from 'node:assert/strict';
import {test} from './browser.mjs';

const key='rillmark.toolbar.autoHide';
const hidden=p=>p.waitForFunction(()=>document.querySelector('#editor-header').getBoundingClientRect().bottom<=0);
const shown=p=>p.waitForFunction(()=>document.querySelector('#editor-header').getBoundingClientRect().top===0);
const geometry=p=>p.evaluate(()=>[scrollPane.getBoundingClientRect().top,scrollPane.scrollTop,scrollPane.clientHeight]);
const focused=p=>p.evaluate(()=>document.activeElement.id);
const mark=f=>f.evaluate(el=>{
  el.focus();el.setSelectionRange(1,4,'backward');window.field=el;
});
const selected=f=>f.evaluate(el=>[
  el.selectionStart,el.selectionEnd,el.selectionDirection,el===document.activeElement,el===window.field
]);
const wanted=[1,4,'backward',true,true];
async function enable(p,q){
  await q('#view').click();await q('#hide-toolbar').click();
  await hidden(p);
  assert.equal((await geometry(p))[0],0);
}

await test(async(p,k,f,q)=>{
  assert.equal((await geometry(p))[0],46);
  await f.fill('前🌍星空');await mark(f);
  await enable(p,q);
  const before=await geometry(p);
  assert.deepEqual(await selected(f),wanted);
  assert.equal(await p.evaluate(key=>localStorage.getItem(key),key),'1');
  await p.mouse.move(11,2);await shown(p);
  await p.mouse.move(180,18);
  assert.equal((await q('#editor-header').boundingBox()).height,46);
  assert.deepEqual(await geometry(p),before);
  await p.mouse.move(230,200);await hidden(p);
  assert.deepEqual(await selected(f),wanted);
  await f.dispatchEvent('keydown',{key:'F10',code:'F10',isComposing:true});
  await hidden(p);
  await k.press('F10');await shown(p);assert.equal(await focused(p),'workspace');
  await k.press('End');assert.equal(await focused(p),'source');
  await k.press('ArrowRight');assert.equal(await focused(p),'workspace');
  await k.press('ArrowLeft');assert.equal(await focused(p),'source');
  await k.press('Escape');await hidden(p);
  assert.deepEqual(await selected(f),wanted);
  await k.press('Control+f');await q('#find-panel').waitFor();
  assert.ok((await q('#find-panel').boundingBox()).y>=46);
  await k.press('Escape');await hidden(p);
  await p.reload();await q('body[data-ready]').waitFor();await hidden(p);
  await p.mouse.move(320,1);await shown(p);
  await q('#export').click();
  await p.mouse.move(320,240);
  const exportArea=await q('#export-panel').boundingBox();
  assert.ok(exportArea.y>=44);
  await k.press('Escape');
  await p.mouse.move(444,2);await shown(p);await q('#view').click();
  assert.equal(await q('#hide-toolbar').getAttribute('aria-pressed'),'true');
  await q('#hide-toolbar').click();await shown(p);
  assert.equal((await geometry(p))[0],46);
  await p.evaluate(key=>localStorage.setItem(key,'invalid'),key);
  await p.reload();await q('body[data-ready]').waitFor();await shown(p);
  assert.equal((await geometry(p))[0],46);
});

await test(async(p,k,f,q)=>{
  await p.addInitScript(key=>{
    localStorage.setItem(key,'1');
    Object.defineProperty(navigator,'platform',{value:'Win32'});
    window.ipc={postMessage(){}};
  },key);
  await p.reload();await q('body[data-ready]').waitFor();await hidden(p);
  await f.fill('前🌍星空');await mark(f);
  await q('#toolbar-edge').evaluate(el=>el.click());await shown(p);
  assert.equal((await q('#editor-header').boundingBox()).height,74);
  await q('#view').click();
  const view=await q('#view-panel').boundingBox();
  assert.ok(view.y>=72&&view.x+view.width<=356&&view.y+view.height<=648);
  await k.press('Escape');
  assert.deepEqual(await selected(f),wanted);
  await k.press('F10');await shown(p);
  await k.press('Enter');
  await p.evaluate(()=>rillNative({type:'folder',root:true,name:'文库',key:'root',entries:[]}));
  await q('#workspace-filter').focus();
  await hidden(p);
  assert.equal((await q('#workspace-panel').boundingBox()).y,0);
  await p.mouse.move(27,2);await shown(p);
  await p.mouse.move(172,207);await hidden(p);
  assert.ok(await q('#workspace-panel').isVisible());
  await q('#workspace-close').click();
  await f.focus();await k.press('Control+/');await hidden(p);
  await mark(f);await k.press('F10');await shown(p);
  await k.press('F10');await hidden(p);
  assert.deepEqual(await selected(f),wanted);
  assert.equal(await q('#raw').inputValue(),'前🌍星空');
},{width:356,height:648});

await test(async(p,k,f,q)=>{
  await p.addInitScript(key=>{
    localStorage.setItem(key,'1');
    localStorage.setItem('rillmark.shortcuts.v1','{"italic":"F10"}');
  },key);
  await p.reload();await q('body[data-ready]').waitFor();
  await f.fill('正文');await f.selectText();await k.press('F10');
  assert.equal(await f.inputValue(),'*正文*');await hidden(p);
  await k.press('Control+F10');await shown(p);
  await k.press('Escape');await hidden(p);
  await p.mouse.move(200,2);await shown(p);
  await q('#view').click();
  assert.equal(await q('#hide-toolbar kbd').textContent(),'Ctrl+F10');
  await k.press('Escape');
});

await test(async(p,k,f,q)=>{
  const choose=p.waitForEvent('filechooser');
  await q('#open').click();
  await (await choose).setFiles({name:'长稿.md',mimeType:'text/markdown',
    buffer:Buffer.from('前🌍星空\n\n'+'后续行\n\n'.repeat(192000))});
  await q('.flow-run p').first().click();
  await mark(f);await enable(p,q);
  const position=await geometry(p);
  await k.press('F10');await shown(p);
  assert.deepEqual(await geometry(p),position);
  await k.press('Escape');await hidden(p);
  assert.deepEqual(await selected(f),wanted);
  await k.press('Control+f');await q('#page-search').waitFor();
  assert.ok((await q('#page-search').boundingBox()).y>=46);
  await k.press('Escape');await hidden(p);
  assert.ok(await p.evaluate(()=>state.large&&!dirty&&flow.store.pieces.length<=3));
});
