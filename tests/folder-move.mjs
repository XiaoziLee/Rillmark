import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.outbox=[];window.ipc={postMessage:s=>outbox.push(JSON.parse(s))}});
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(i=>rillNative(i),info);
  const moved=()=>p.evaluate(()=>outbox.filter(o=>o.op==='relocateEntry'));
  await q('#workspace').click();
  await reply({type:'folder',name:'手册',root:true,key:'r',entries:[
    {key:'folder',folder:true,name:'附录'},
    {key:'source',folder:false,name:'一.md'},
    {key:'collision',folder:false,name:'二.md'},
  ]});
  const item=name=>q('#workspace-tree').getByTitle(name,{exact:true});
  await item('一.md').dragTo(item('附录'));
  assert.equal(await q('#entry-destination option:checked').textContent(),'手册/附录');
  assert.equal((await moved()).length,0);
  await k.press('Escape');
  assert.ok(await item('一.md').isVisible());
  await item('一.md').dragTo(item('附录'));
  await q('#entry-submit').click();
  assert.equal(await p.evaluate(()=>outbox.at(-1).op),'listFolder');
  await reply({type:'folder',name:'附录',key:'folder',root:false,entries:[
    {key:'exists',folder:false,name:'二.md'}
  ]});
  const [r]=await moved();
  assert.deepEqual([r.key,r.destination,r.name],['source','folder','一.md']);
  await reply({type:'entryCreated',id:r.id,entry:{name:r.name,key:r.key,folder:false}});
  await item('附录/一.md').waitFor();
  assert.equal(await item('一.md').count(),0);
  await item('二.md').click({button:'right'});
  await q('#folder-actions button').filter({hasText:'移动到'}).click();
  await q('#entry-submit').click();
  assert.match(await q('#folder-actions small').textContent(),/存在/);
  assert.equal((await moved()).length,1);
  await k.press('Escape');
  await item('附录/一.md').dragTo(q('#workspace-name'));
  await q('#entry-submit').click();
  const back=(await moved()).at(-1);
  assert.equal(back.destination,'r');
  await reply({type:'entryCreated',id:back.id,message:'请先保存当前文稿'});
  assert.match(await q('#folder-actions small').textContent(),/请先保存/);
  assert.ok(await item('附录/一.md').isVisible());
});
