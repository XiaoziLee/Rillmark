import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.notes=[];
    window.__rillFileTickets=1;
    window.ipc={postMessage:raw=>notes.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const panel=q('#draft-notice');
  const reply=m=>p.evaluate(m=>rillNative(m),m);
  const output=(reason,message)=>reply({type:'draftNotice',reason,message});
  await output('recovery','无法恢复 · 原件和草稿都保留');
  assert.equal(await panel.getByRole('alert').innerText(),'无法恢复 · 原件和草稿都保留');
  assert.ok(await p.evaluate(()=>!dirty&&!notes.some(m=>m.op.startsWith('draft'))));
  await f.fill('继续写稿');
  const id=await p.evaluate(()=>{flushDraft();return notes.filter(m=>m.op==='draft').at(-1).draftTicket});
  for(let i=0;i<2;i++)await output('cleanup','草稿未能清除 <em>请检查</em>');
  assert.equal(await panel.locator('p').count(),2);
  assert.equal(await panel.locator('em').count(),0);
  await reply({type:'draftError',draftTicket:id,message:'空间不足'});
  assert.equal(await q('#name').getAttribute('title'),'空间不足');
  await panel.getByRole('button').click();
  assert.equal(await panel.count(),0);
  assert.equal(await q('#name').getAttribute('title'),'空间不足');
  assert.ok(await p.evaluate(()=>dirty&&state.text==='继续写稿'));
  await output('cleanup','下次启动可能再次提示恢复');
  const retry=await p.evaluate(()=>{flushDraft();return notes.filter(m=>m.op==='draft').at(-1).draftTicket});
  await reply({type:'draftSaved',draftTicket:retry});
  assert.equal(await q('#name').getAttribute('title'),null);
  assert.ok(await panel.isVisible());
  await p.emulateMedia({media:'print'});assert.ok(await panel.isHidden());
  await p.emulateMedia({media:'screen'});assert.ok(await panel.isVisible());
  await panel.getByRole('button').click();
  assert.equal(await panel.count(),0);
  assert.ok(await p.evaluate(()=>dirty&&!pendingSave));
},{width:520,height:380});
console.log('Recovery and cleanup warnings remain readable apart from current draft status and never enter print');
