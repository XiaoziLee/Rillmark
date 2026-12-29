import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const buffer=await readFile('docs/media/Rillmark.png');
const img={name:'点[一].png',mimeType:'image/png',buffer};
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.images=[];
    window.ipc={postMessage:raw=>{
      const m=JSON.parse(raw);
      if(m.op==='copyImage')images.push(m);
      if(m.op==='image')rillNative({type:'image',path:m.path,url:images.at(-1).data});
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const open=async content=>{
    await p.evaluate(text=>rillNative({type:'opened',name:'草 稿.md',documentId:8,size:99,text}),content);
    await q('#paper p').last().click();await k.press('End');
  };
  const insert=files=>q('#image-files').setInputFiles(files);
  const reply=i=>p.evaluate(info=>rillNative({type:'imageCopy',id:images.at(-1).id,...info}),i);
  const source='---\ntypora-copy-images-to: "./$'+'{filename}.assets/图片"\n---\n\n原稿';
  await open(source);
  await q('#view').click();await q('#copy-images-on-insert').click();await k.press('Escape');
  await insert(img);await p.waitForFunction(()=>images.length===1);
  const request=await p.evaluate(()=>images[0]);
  assert.equal(request.folder,'草 稿.assets/图片');
  assert.equal(request.name,'点 一.png');
  assert.equal(request.data,'data:image/png;base64,'+buffer.toString('base64'));
  const relative='./草 稿.assets/图片/点 一-2.png';
  await reply({relative});
  await p.waitForFunction(()=>document.querySelector('#paper img')?.naturalWidth===128);
  assert.equal(await p.evaluate(()=>state.text),source+'![点\\[一\\]](<'+relative+'>)');
  await k.press('Control+z');assert.equal(await p.evaluate(()=>state.text),source);
  await open('---\ntypora-copy-images-to: ../上级\n---\n\n保留');
  await insert(img);
  assert.match(await q('#toast').textContent(),/有效子目录/);
  assert.equal(await p.evaluate(()=>images.length),1);
  await open('段落');await insert([img,img]);
  await p.waitForFunction(()=>images.length===2);
  assert.equal(await p.evaluate(()=>images.at(-1).folder),'assets');
  await reply({relative:'./assets/图.png'});
  await p.waitForFunction(()=>images.length===3);
  await reply({message:'目标只读'});
  assert.match(await q('#picture-transfer').textContent(),/已复制 1 \/ 2 张.*目标只读.*保留磁盘副本/);
  await q('#picture-transfer button').first().click();
  assert.equal(await q('#insert-copied').count(),0);
  assert.match(await q('#toast').textContent(),/保留在磁盘上/);
  assert.equal(await p.evaluate(()=>state.text),'段落');
  await insert(img);await p.waitForFunction(()=>images.length===4);
  await f.fill('新内容');await reply({relative:'./assets/副本.png'});
  assert.equal(await p.evaluate(()=>state.text),'新内容');
  await open(source);
  await f.evaluate((el,base64)=>{
    const dt=new DataTransfer();
    const bytes=Uint8Array.from(atob(base64),ch=>ch.charCodeAt(0));
    dt.items.add(new File([bytes],'截屏 1.png',{type:'image/png'}));
    const event=new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true});
    // Firefox constructs an empty transfer for synthetic ClipboardEvents.
    // Supply only the test's generated bitmap, never the system clipboard.
    if(!event.clipboardData?.files.length)Object.defineProperty(event,'clipboardData',{value:dt});
    el.dispatchEvent(event);
  },buffer.toString('base64'));
  await p.waitForFunction(()=>images.length===5);
  const capture=await p.evaluate(()=>images.at(-1));
  assert.equal(capture.folder,'草 稿.assets/图片');
  assert.equal(capture.name,'截屏 1.png');
  assert.equal(capture.data,'data:image/png;base64,'+buffer.toString('base64'));
  const next='./草 稿.assets/图片/截屏 1.png';
  await reply({relative:next});
  await p.waitForFunction(()=>document.querySelector('#paper img')?.naturalWidth===128);
  assert.equal(await p.evaluate(()=>state.text),source+'![截屏 1](<'+next+'>)');
  await k.press('Control+z');assert.equal(await p.evaluate(()=>state.text),source);
  await p.reload();await q('body[data-ready]').waitFor();
  await q('#view').click();
  assert.equal(await q('#copy-images-on-insert').getAttribute('aria-pressed'),'true');
});
