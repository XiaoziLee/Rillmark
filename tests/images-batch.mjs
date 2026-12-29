import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';
const png='data:image/png;base64,'+(await readFile('docs/media/Rillmark.png')).toString('base64');
await test(async(p,k,f,q)=>{
  const network=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
  await p.addInitScript(png=>{
    window.copies=[];
    window.ipc={postMessage:raw=>{
      const m=JSON.parse(raw);
      if(m.op==='image')rillNative({type:'image',path:m.path,url:m.path==='./bad.png'?null:png});
      if(m.op==='copyImage')copies.push(m);
    }};
  },png);
  await p.reload();await q('body[data-ready]').waitFor();
  const src=['---','typora-copy-images-to: ./配 图','---','','原稿🌏 ![图](./a.png "说明")',
    '','<img src="./a.png" alt="另一个" width="77" />','','![嵌入]('+png+')',
    '','![网络](https://example.com/n.png)','','![缺失](./bad.png)','','`![原样](./a.png)`'].join('\n');
  const open=async()=>{
    await p.evaluate(text=>rillNative({type:'opened',documentId:3,name:'原稿.md',text}),src);
    await q('#view').click();await q('#collect-images').click();
  };
  const box=q('#picture-collection');
  const go=box.getByText('复制并更新引用');
  const reply=relative=>p.evaluate(relative=>rillNative({type:'imageCopy',id:copies.at(-1).id,relative}),relative);
  await open();
  assert.match(await box.innerText(),/3 张本地图片.*4 处引用.*跳过 1/);
  await go.click();await p.waitForFunction(()=>copies.length===1);
  assert.equal(await p.evaluate(()=>copies[0].folder),'配 图');
  await reply('./配 图/a.png');
  await p.waitForFunction(()=>copies.length===2);
  await reply('./配 图/b.png');
  await box.getByText('关闭').waitFor();
  assert.match(await box.innerText(),/已更新 3 处引用，1 张未完成/);
  const text=await p.evaluate(()=>state.text);
  assert.ok(text.includes('![图](<./配 图/a.png> "说明")'));
  assert.ok(text.includes('<img src="./配 图/a.png" alt="另一个" width="77" />'));
  assert.ok(text.includes('![嵌入](<./配 图/b.png>)'));
  assert.ok(text.endsWith('`![原样](./a.png)`'));
  await box.getByText('关闭').click();await k.press('Control+z');
  assert.ok(await p.evaluate(src=>state.text===src&&!dirty,src));
  await open();await go.click();await p.waitForFunction(()=>copies.length===3);
  await box.getByText('停止').click();await reply('./配 图/c.png');await box.waitFor({state:'hidden'});
  assert.ok(await p.evaluate(src=>state.text===src&&!dirty,src));
  assert.equal(await p.evaluate(()=>copies.length),3);
  assert.deepEqual(network,[]);
});
