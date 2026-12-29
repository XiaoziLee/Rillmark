import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.packets=[];
    window.ipc={postMessage:s=>{
      const m=JSON.parse(s);
      if(m.op==='image'){
        packets.push(m);
        const url=document.createElement('canvas').toDataURL();
        queueMicrotask(()=>rillNative({type:'image',base:m.base,path:m.path,url,siteRoot:m.siteRoot}));
      }
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const source=['/local/图%20一.png','C:/local/disk.jpg','https://example.invalid/x.png','//host/other.png','/dir/../a.gif','file:///local/img.png'].map((s,i)=>'!['+i+']('+s+')').join('\n\n');
  const load=(text,recovered=false)=>p.evaluate(({text,recovered})=>{
    packets.length=0;rillNative({type:'opened',name:'文稿.md',text,recovered,documentId:1})
  },{text,recovered});
  await load(source);
  const count=()=>p.evaluate(()=>packets.length);
  assert.equal(await count(),0);
  const toggle=async()=>{await q('#view').click();await q('#picture-absolute').click();await k.press('Escape')};
  await toggle();
  await p.waitForFunction(()=>[...paper.querySelectorAll('img')].filter(i=>i.naturalWidth).length===2);
  assert.equal(await count(),2);
  const messages=await p.evaluate(()=>packets);
  assert.deepEqual(messages.map(x=>x.path),['/local/图%20一.png','C:/local/disk.jpg']);
  assert.ok(messages.every(m=>m.localPath&&m.documentId===1));
  assert.equal(await p.evaluate(()=>imageDestination('C:/local/a b.png')),'C:/local/a%20b.png');
  const old=messages[0];
  await toggle();
  assert.equal(await q('#paper img').count(),0);
  await p.evaluate(m=>rillNative({type:'image',...m,url:document.createElement('canvas').toDataURL()}),old);
  assert.equal(await q('#paper img').count(),0);
  assert.equal(await p.evaluate(()=>serialized()),source);
  await toggle();
  await load('---\ntypora-root-url: ./site\n---\n\n![图](/site.png)');
  const site=await p.evaluate(()=>packets[0]);
  assert.equal(site.siteRoot,'./site');assert.equal(site.localPath,undefined);
  await load('![图](/local/图.png)',true);
  assert.equal(await count(),0);
});
await test(async(p,k,f,q)=>{
  await q('#view').click();assert.equal(await q('#picture-absolute').count(),0);
  assert.equal(await p.evaluate(()=>imageDestination('C:/local/pic.png')),undefined);
});
