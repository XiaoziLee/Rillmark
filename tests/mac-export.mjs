import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.outbox=[];
    window.ipc={postMessage:value=>outbox.push(JSON.parse(value))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const menu=command=>p.evaluate(command=>rillNative({type:'menu',command}),command);
  await f.fill('🌿 临时 Markdown');
  for(const format of ['docx','odt','rtf','epub','pptx','revealjs','latex','opml','gfm','commonmark','markdown']){
    await menu('mac-convert-'+format);
    const box=q('#convert-settings[open]');
    await box.waitFor();
    assert.equal(await box.locator('select[name="format"]').inputValue(),format);
    assert.equal(await q('#export-panel').count(),0);
    assert.equal(await box.locator('[name=texSize]').isVisible(),format==='latex');
    await k.press('Escape');await box.waitFor({state:'hidden'});
    assert.equal(await f.inputValue(),'🌿 临时 Markdown');
  }
  for(const [cmd,id] of [['mac-html','html-settings'],['mac-image','image-settings'],
      ['mac-pdf','print-settings'],['mac-presets','export-presets-menu']]){
    await menu(cmd);await q('#'+id).waitFor();await k.press('Escape');await q('#'+id).waitFor({state:'hidden'});
  }
  await menu('mac-convert-unknown');assert.equal(await q('dialog[open]').count(),0);
  assert.ok(await p.evaluate(()=>dirty&&!outbox.some(x=>['save','convert','savePages','saveAs'].includes(x.op))));
  await p.evaluate(()=>rillNative({type:'opened',documentId:7,name:'长稿.md',large:true,text:'甲'.repeat(20000),size:3500000,page:0,offset:0,next:65536}));
  await menu('mac-convert-docx');
  assert.equal(await q('#convert-settings[open]').count(),0);
  assert.match(await q('#toast').textContent(),/大文稿/);
});
console.log('Mac direct export menus select the real writer and retain the document on cancel');
