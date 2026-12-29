import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const file={name:'一 图.png',mimeType:'image/png',buffer:await readFile('docs/media/Rillmark.png')};
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.copies=[];window.reads=[];
    window.ipc={postMessage:raw=>{
      const msg=JSON.parse(raw);
      if(msg.op==='copyImage')copies.push(msg);
      if(msg.op==='image'){
        reads.push(msg);
        rillNative({type:'image',path:msg.path,url:copies.at(-1).data});
      }
    }};
  });
  const reload=async()=>{await p.reload();await q('body[data-ready]').waitFor()};
  const load=async(text='甲')=>{
    await p.evaluate(text=>rillNative({type:'opened',name:'稿.md',documentId:9,size:222,text}),text);
    await q('#paper p').last().click();await f.evaluate(n=>n.setSelectionRange(n.value.length,n.value.length));
  };
  const insert=async()=>{
    const count=await p.evaluate(()=>copies.length);
    await q('#image-files').setInputFiles(file);
    await p.waitForFunction(n=>copies.length===n+1,count);
    return p.evaluate(()=>copies.at(-1).absolute??false);
  };
  const reply=absolute=>p.evaluate(absolute=>rillNative({type:'imageCopy',id:copies.at(-1).id,
    relative:'./assets/一 图.png',absolute}),absolute);
  const text=()=>p.evaluate(()=>state.text);
  const choose=q('#copy-images-absolute');
  await reload();await load();
  await q('#view').click();assert.ok(await choose.isHidden());
  await q('#copy-images-on-insert').click();await choose.click();
  assert.match(await q('#copy-path-confirm p').first().textContent(),/用户名/);
  await k.press('Escape');
  assert.equal(await p.evaluate(()=>absoluteOnInsert),false);
  await q('#view').click();await choose.click();
  await q('#copy-path-confirm button').last().click();
  await reload();await load();
  assert.equal(await insert(),true);
  await reply('/Users/写作/项目/assets/一 图.png');
  await p.waitForFunction(()=>document.querySelector('#paper img')?.naturalWidth===128);
  assert.equal(await text(),'甲![一 图](</Users/写作/项目/assets/一 图.png>)');
  assert.equal(await p.evaluate(()=>reads.at(-1).localPath),true);
  await k.press('Control+z');assert.equal(await text(),'甲');
  await q('#view').click();await q('#picture-encodeCopies').click();await k.press('Escape');
  await load();assert.equal(await insert(),true);
  await reply('D:/手册 (1)/assets/一 图.png');
  await p.waitForFunction(()=>state.text.includes('D:/'));
  assert.equal(await text(),'甲![一 图](D:/手册%20%281%29/assets/一%20图.png)');
  await load();assert.equal(await insert(),true);
  await reply('D:/手册/其他.png');
  assert.equal(await text(),'甲');
  assert.match(await q('#toast').textContent(),/正文保持不变/);
  await load('---\ntypora-root-url: ./图片\n---\n\n甲');
  assert.equal(await insert(),false);await reply(null);
  assert.ok((await text()).endsWith('甲![一 图](./assets/一%20图.png)'));
  await load();assert.equal(await insert(),true);
  await q('#view').click();await choose.click();await k.press('Escape');
  await reply('D:/手册/assets/一 图.png');assert.equal(await text(),'甲');
  await reload();await load();assert.equal(await insert(),false);await reply(null);
  assert.equal(await text(),'甲![一 图](./assets/一%20图.png)');
});
