import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mkdir,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const folder=await mkdtemp(join(tmpdir(),'quick-open-'));
try{
  for(const name of ['甲','乙']){
    await mkdir(join(folder,name));
    await writeFile(join(folder,name,'星球笔记.md'),'# '+name);
  }
  await test(async(p,k,f,q)=>{
    await p.evaluate(()=>{
      window.reads=0;const read=File.prototype.arrayBuffer;
      File.prototype.arrayBuffer=function(){window.reads++;return read.call(this)};
    });
    const event=p.waitForEvent('filechooser');
    await q('#workspace').click();await (await event).setFiles(folder);
    await q('#workspace-quick').click();
    const search=q('#quick-open input');
    await search.fill('星笔');
    await p.waitForFunction(()=>document.querySelectorAll('#quick-open [role=option]').length===2);
    assert.equal(await p.evaluate(()=>window.reads),0);
    await search.fill('乙星记');
    assert.equal(await q('#quick-open [aria-selected=true] small').textContent(),'乙/星球笔记.md');
    await k.press('Enter');await q('h1').waitFor();
    assert.equal(await q('h1').textContent(),'乙');
    assert.equal(await p.evaluate(()=>window.reads),1);
    await k.press('Control+Shift+o');
    await p.waitForFunction(()=>document.querySelectorAll('#quick-open [role=option]').length===2);
    assert.equal(await q('#quick-open [aria-selected=true] small').textContent(),'乙/星球笔记.md');
    await k.press('ArrowDown');await k.press('Escape');
    assert.equal(await q('h1').textContent(),'乙');
    assert.equal(await p.evaluate(()=>window.reads),1);
  },{width:360,height:520});
}finally{await rm(folder,{recursive:true,force:true})}

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.outbox=[];
    window.ipc={postMessage:s=>outbox.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(o=>rillNative(o),info);
  await q('#workspace').click();
  await reply({type:'folder',root:true,name:'文档',key:'root',entries:[{name:'子目录',key:'f1',folder:true}]});
  await k.press('Control+Shift+o');
  await p.waitForFunction(()=>outbox.some(r=>r.op==='listFolder'&&r.key==='f1'));
  await reply({type:'folder',root:false,key:'f1',entries:[{name:'测试.md',folder:false,key:'opaque'}]});
  await q('#quick-open input').fill('测试');
  await k.press('Enter');
  assert.deepEqual(await p.evaluate(()=>outbox.filter(r=>r.op==='openEntry')),[{op:'openEntry',key:'opaque'}]);
});
console.log('quick open names, recent ranking, duplicate paths, cancellation and native opaque keys OK');
