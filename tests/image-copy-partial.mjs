import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

const buffer=await readFile('docs/media/Rillmark.png');
const files=['一','二','三','四'].map(name=>({name:name+'.png',mimeType:'image/png',buffer}));
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    localStorage.setItem('rillmark.images.autoCopy','1');
    window.copies=[];
    window.ipc={postMessage:raw=>{
      const m=JSON.parse(raw);
      if(m.op==='copyImage')copies.push(m);
      if(m.op==='image')rillNative({type:'image',path:m.path,url:copies.at(-1).data});
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const source='\ufeff甲乙\r\n';
  const open=()=>p.evaluate(text=>{
    rillNative({type:'opened',name:'文.md',size:11,documentId:8,text});
    draw(1);
  },source);
  let count=0;
  const reply=async data=>{
    await p.waitForFunction(n=>copies.length===n,++count);
    await p.evaluate(v=>rillNative({type:'imageCopy',id:copies.at(-1).id,...v}),data);
  };
  const accept=q('#insert-copied');
  const partial=async()=>{
    await open();
    await q('#image-files').setInputFiles(files);
    await reply({relative:'./assets/一.png'});
    await reply({relative:'./assets/二-2.png'});
    await reply({message:'无法写入'});
    await accept.waitFor();
    assert.match(await q('#picture-transfer').textContent(),/已复制 2 \/ 4 张.*无法写入.*保留磁盘副本/);
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty,copies.length]),[source,false,count]);
  };
  await partial();await p.setViewportSize({width:360,height:520});await accept.click();
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty,copies.length]),
    ['\ufeff甲![一](./assets/一.png)\r\n\r\n![二](./assets/二-2.png)乙\r\n',true,count]);
  await k.press('Control+z');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[source,false]);
  await k.press('Control+y');assert.equal(await p.evaluate(()=>copies.length),count);
  assert.match(await p.evaluate(()=>state.text),/二-2\.png/);
  await partial();await k.press('Escape');assert.equal(await accept.count(),0);
  await partial();await f.evaluate(el=>el.setSelectionRange(0,0));await accept.click();
  assert.equal(await p.evaluate(()=>serialized()),source);
  await partial();await f.focus();await k.insertText('新');
  assert.equal(await accept.count(),0);
  assert.equal(await p.evaluate(()=>serialized()),'\ufeff甲新乙\r\n');
  await partial();await p.evaluate(()=>workspaceCatalog.relocate('另存.md',null));
  assert.equal(await accept.count(),0);
  await partial();await p.evaluate(()=>{pendingSave={as:true}});await accept.click();
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty,copies.length]),[source,false,count]);
});
console.log('Only explicitly accepted copies enter one undo group. Moving, typing, relocation and pending save cannot commit links.');
