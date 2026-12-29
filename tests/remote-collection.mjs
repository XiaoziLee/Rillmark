import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  const data=await p.evaluate(()=>document.createElement('canvas').toDataURL());
  const requests=[];
  await p.route('https://**/*',route=>{
    const url=route.request().url();
    requests.push(url);
    return route.fulfill({headers:{'access-control-allow-origin':'*'},status:url.includes('missing')?404:200,
      contentType:'image/png',body:Buffer.from(data.split(',')[1],'base64')});
  });
  await p.addInitScript(data=>{
    window.copies=[];
    window.ipc={postMessage:msg=>{
      const m=JSON.parse(msg);
      if(m.op==='image')rillNative({type:'image',path:m.path,url:data});
      if(m.op==='copyImage'){
        copies.push(m);
        rillNative({type:'imageCopy',id:m.id,relative:'./assets/'+copies.length+'.png'});
      }
    }};
  },data);
  await p.reload();await q('body[data-ready]').waitFor();
  const link='https://gallery.invalid/fig.png?size=42';
  const missing='https://gallery.invalid/missing.jpg';
  const source='![本地](./fig.png)\n\n![远]('+link+' "图")\n\n<img src="'+link+'" width="40">\n\n'+
    '![错]('+missing+')\n\n![略](https://other.invalid/b.png)\n\n`![例]('+link+')`';
  const open=async text=>{
    await p.evaluate(text=>rillNative({type:'opened',documentId:4,name:'文章.md',text}),text);
    await q('#view').click();await q('#collect-images').click();
  };
  const box=q('#picture-collection'),checks=box.locator('input');
  await open(source);
  assert.equal(await checks.count(),3);
  assert.equal(await box.locator('input:checked').count(),0);
  await checks.nth(0).check();await checks.nth(1).check();
  assert.deepEqual(requests,[]);
  await box.getByText('下载、复制并更新引用').click();
  await box.getByText('关闭').waitFor();
  assert.deepEqual(requests,[link,missing]);
  assert.match(await box.innerText(),/已更新 3 处引用，1 张未完成/);
  const out=await p.evaluate(()=>({text:state.text,copies}));
  assert.deepEqual(out.copies.map(c=>c.name),['fig.png','fig.png']);
  assert.equal(out.copies[1].data,data);
  assert.equal(out.text,source.replace('./fig.png','./assets/1.png').replace(link,'./assets/2.png').replace(link,'./assets/2.png'));
  await box.getByText('关闭').click();await k.press('Control+z');
  assert.equal(await p.evaluate(()=>state.text),source);
  const single='![一]('+link+')';
  await open(single);
  assert.ok(await box.getByText('复制并更新引用').isDisabled());
  await checks.check();
  await p.evaluate(()=>{
    window.ended=false;
    window.fetch=(url,opt)=>new Promise((resolve,reject)=>{
      opt.signal.onabort=()=>{window.ended=true;reject(new Error())};
    });
  });
  await box.getByText('下载、复制并更新引用').click();
  await box.getByText('停止').click();await box.waitFor({state:'detached'});
  assert.deepEqual(await p.evaluate(()=>[window.ended,state.text,copies.length]),[true,single,2]);
});
console.log('Selected remote raster collection, same file names, duplicate references, partial recovery, undo, abort OK');
