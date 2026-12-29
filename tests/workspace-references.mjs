import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.outbox=[];window.ipc={postMessage:t=>outbox.push(JSON.parse(t))}});
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(x=>rillNative(x),info);
  const file=name=>q('#workspace-tree').getByTitle(name,{exact:true});
  const source='\ufeff参见 [附录](./a.md#位置 "标题")\r\n\r\n[同一份](a.md)，`[例](a.md)`\r\n';
  const review=q('#workspace-references'),accept=review.locator('button').last();
  const request=()=>p.evaluate(()=>outbox.filter(i=>i.op==='relocateEntry').at(-1));
  const text=()=>p.evaluate(()=>serialized());
  await q('#workspace').click();
  await reply({type:'folder',name:'文集',root:true,key:'root',entries:[
    {key:'cur',name:'正文.md',folder:false},{key:'a',name:'a.md',folder:false},
    {key:'folder',name:'附页',folder:true,entries:[]}
  ]});
  await file('正文.md').click();
  await reply({type:'opened',entryKey:'cur',documentId:9,name:'正文.md',text:source});
  const finish=async()=>{
    const entry=await request();assert.equal(entry.key,'a');
    await reply({type:'entryCreated',id:entry.id,entry:{name:entry.name,key:'a',folder:false},undo:7});
    await review.waitFor();
  };
  await file('a.md').click({button:'right'});
  await q('#folder-actions button').filter({hasText:'重命名'}).click();
  const newName='附录 (1).md';
  await q('#entry-name').fill(newName);await q('#entry-submit').click();
  await finish();assert.equal(await text(),source);
  assert.equal(await review.locator('input').count(),2);
  await review.locator('input').last().uncheck();await accept.click();
  const next=source.replace('./a.md','./%E9%99%84%E5%BD%95%20%281%29.md');
  assert.equal(await text(),next);
  await k.press('Control+z');assert.equal(await text(),source);
  await k.press('Control+y');assert.equal(await text(),next);
  await file(newName).dragTo(file('附页'));
  await q('#entry-submit').click();await finish();
  await accept.click();
  const moved=next.replace('./%','./%E9%99%84%E9%A1%B5/%');
  assert.equal(await text(),moved);
  await file('附页/'+newName).click({button:'right'});
  await q('#entry-undo').click();await finish();
  await k.press('Escape');
  assert.equal(await text(),moved);
  assert.equal(await file(newName).count(),1);
  assert.equal(await p.evaluate(()=>outbox.some(m=>m.op==='save')),false);
  assert.deepEqual(await p.evaluate(()=>{
    const before={current:['d','cur.md'],target:['d']},after={current:['a','d','cur.md'],target:['a','d']};
    return ['../other.md','./same.md','%2E%2E/hidden.md','../../../foo.md','../escape%2fme.md'].map(path=>
      rebaseDocumentPath(path,before,after,true)??null);
  }),['../../other.md','./same.md',null,null,null]);
});
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.ipc={postMessage:()=>{}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const original='[文稿](b.md)\n\n[别处](../../../x.md)';
  await p.evaluate(text=>{
    const current={name:'a.md'},dest={name:'field',folder:true,entries:[]};
    loadFile({name:'a.md',text});
    const root={entries:[current,dest]},catalog={root:()=>root,current:entry=>entry===current};
    state.readOnly=true;
    if(workspaceReferencePlan(catalog,current))throw Error('read-only rebase');
    state.readOnly=false;
    const offer=workspaceReferencePlan(catalog,current);
    root.entries.shift();dest.entries.push(current);offer();
    window.staleRelocation=()=>{dest.name='other'};
  },original);
  const review=q('#workspace-references');
  assert.deepEqual(await review.locator('span').allTextContents(),['../b.md']);
  await p.evaluate(()=>staleRelocation());
  await review.locator('button').last().click();
  assert.equal(await p.evaluate(()=>state.text),original);
  assert.equal(await p.evaluate(()=>dirty),false);
});
console.log('Review current Markdown links after rename, move and reverse, preserving BOM, titles and code');
