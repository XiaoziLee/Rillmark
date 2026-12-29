import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.clock.install();
  await p.addInitScript(()=>{
    window.sent=[];
    window.ipc={postMessage:text=>sent.push(JSON.parse(text))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const checks=()=>p.evaluate(()=>sent.filter(m=>m.op==='checkDisk'));
  await reply({type:'opened',name:'a.md',text:'',size:0,documentId:12});
  await p.clock.fastForward(4200);
  const old=(await checks()).at(-1);
  assert.equal(old.documentId,12);
  // The native relocation of a clean file changes its version, not its
  // document ID. The old request is invalidated without an IPC response.
  await p.evaluate(()=>workspaceCatalog.relocate('b.md'));
  await p.clock.fastForward(700);
  assert.equal((await checks()).length,2);
  const next=(await checks()).at(-1);
  assert.notEqual(next.id,old.id);
  assert.equal(next.documentId,12);
  await reply({...old,type:'diskCheck',status:'missing'});
  const warning=q('#disk-warning');
  assert.equal(await warning.isHidden(),true);
  await reply({...next,type:'diskCheck',status:'modified'});
  assert.equal(await warning.isVisible(),true);
  await warning.click();
  assert.equal(await q('#disk-review .disk-file').textContent(),'b.md');
  await k.press('Escape');
  // Moving an enclosing folder leaves the active basename unchanged.
  await p.evaluate(()=>workspaceCatalog.relocate('b.md'));
  assert.ok(await warning.isHidden());
  await p.clock.fastForward(700);
  assert.equal((await checks()).length,3);
  await reply({...next,type:'diskCheck',status:'missing'});
  assert.ok(await warning.isHidden());
  await reply({...(await checks()).at(-1),type:'diskCheck',status:'current'});
  assert.ok(await warning.isHidden());
});
console.log('Active rename and containing-folder moves immediately retire stale document probes OK');
