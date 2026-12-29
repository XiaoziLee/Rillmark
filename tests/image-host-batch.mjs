import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
const png='data:image/png;base64,'+(await readFile('docs/media/Rillmark.png')).toString('base64');
const url='https://example.invalid/one.png';
const src='🙂 ![首](./a.png "注") ![次](./b.png) ![尾](./a.png)\n\n`![示例](./c.png)`\n\n<img src="./d.png" width="20">\n\n![远](https://example.invalid/p.png)';
await test(async(p,k,f,q)=>{
  await p.addInitScript(png=>{
    window.uploads=[];
    window.ipc={postMessage:raw=>{
      const o=JSON.parse(raw);
      if(o.op==='uploadImage')uploads.push(o);
      if(o.op==='image')rillNative({type:'image',path:o.path,url:png});
    }};
  },png);
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(t,id)=>p.evaluate(([text,documentId])=>rillNative({type:'opened',text,name:'稿.md',documentId}),[t,id]);
  const text=()=>p.evaluate(()=>state.text);
  const count=()=>p.evaluate(()=>uploads.length);
  const reply=info=>p.evaluate(data=>rillNative({type:'uploadedImage',id:uploads.at(-1).id,...data}),info);
  const start=async()=>{
    const n=await count();
    await q('#view').click();await q('#publish-images').click();
    assert.deepEqual(await q('#image-host li').allTextContents(),['./a.png · 2 处','./b.png · 1 处']);
    assert.equal(await count(),n);
    await q('#image-host button').last().click();
    await p.waitForFunction(n=>uploads.length===n+1,n);
  };
  await open(src,1);await start();await reply({url});
  await p.waitForFunction(()=>uploads.length===2);
  assert.equal(await text(),src);
  await reply({message:'模拟错误'});await q('#image-host').waitFor({state:'detached'});
  assert.equal(await text(),src.replaceAll('./a.png',url));
  await k.press('Control+z');assert.equal(await text(),src);
  await start();await k.press('Escape');await reply({url});assert.equal(await text(),src);
  assert.equal(await count(),3);
  await start();await open('切换后的文稿',2);await reply({url});
  assert.equal(await text(),'切换后的文稿');assert.equal(await count(),4);
},{width:375,height:730});
