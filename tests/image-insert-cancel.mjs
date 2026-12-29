import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const image={name:'截图.png',mimeType:'image/png',buffer:await readFile('docs/media/Rillmark.png')};
await test(async(p,k,f,q)=>{
  const requests=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});
  await p.addInitScript(()=>{
    window.jobs=[];
    window.ipc={postMessage:raw=>{
      const m=JSON.parse(raw);
      if(['uploadImage','copyImage'].includes(m.op))jobs.push(m);
    }};
    localStorage.setItem('rillmark.images.autoCopy','1');
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const open=()=>p.evaluate(()=>{
    rillNative({type:'opened',name:'草稿.md',documentId:3,text:'甲',size:3});draw(1);
  });
  const insert=()=>q('#image-files').setInputFiles([image,image]);
  const wait=n=>p.waitForFunction(n=>jobs.length===n,n);
  const reply=()=>p.evaluate(async()=>{
    const {id,op}=jobs.at(-1);
    rillNative(op==='uploadImage'?{type:'uploadedImage',id,url:'https://example.invalid/abc.png'}:
      {type:'imageCopy',id,relative:'./assets/图.png'});
    await new Promise(done=>requestAnimationFrame(done));
    return [state.text,jobs.length,!!document.querySelector('#picture-transfer')];
  });
  await open();await k.insertText('乙');
  await insert();await wait(1);
  assert.match(await q('#picture-transfer').textContent(),/复制图片 1 \/ 2/);
  await k.press('Escape');assert.match(await q('#toast').textContent(),/磁盘/);
  assert.deepEqual(await reply(),['甲乙',1,false]);
  await insert();await wait(2);await reply();await wait(3);
  const size=p.viewportSize();
  for(const viewport of [size,{width:360,height:520}]){
    await p.setViewportSize(viewport);
    const visible=await p.evaluate(()=>{
      notify('已停止插入图片 · 已提交写入的副本可能保留在磁盘上');
      const button=document.querySelector('#picture-transfer button');
      const r=button.getBoundingClientRect();
      return {separate:document.querySelector('#toast').getBoundingClientRect().bottom<r.top,
        clickable:document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===button};
    });
    assert.deepEqual(visible,{separate:true,clickable:true});
  }
  await q('#picture-transfer button').click();
  await p.setViewportSize(size);
  assert.deepEqual(await reply(),['甲乙',3,false]);
  await q('#view').click();await q('#enable-image-host').click();
  await q('#image-host button').last().click();await f.focus();
  await insert();await wait(4);
  assert.match(await q('#picture-transfer').textContent(),/上传图片 1 \/ 2/);
  await k.press('Control+z');
  assert.match(await q('#toast').textContent(),/图床/);
  assert.deepEqual(await reply(),['甲乙',4,false]);
  await k.press('Control+z');assert.equal(await p.evaluate(()=>state.text),'甲');
  await insert();await wait(5);
  await f.evaluate(el=>el.dispatchEvent(new InputEvent('beforeinput',{inputType:'historyUndo',bubbles:true,cancelable:true})));
  assert.deepEqual(await reply(),['甲',5,false]);
  await insert();await wait(6);await k.insertText('新');await k.press('Control+z');
  assert.deepEqual(await reply(),['甲',6,false]);
  await insert();await wait(7);await open();
  assert.deepEqual(await reply(),['甲',7,false]);
  assert.deepEqual(requests,[]);
});
console.log('Escape, cancel, Undo, edits and replacement invalidate pending copies and uploads without touching prior edits');
