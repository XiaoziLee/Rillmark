import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  const path='https://gallery.invalid/figure.png?size=2#caption';
  const source='![甲]('+path+')\n\n![乙]('+path+')';
  const url=await p.evaluate(()=>{
    const c=document.createElement('canvas');c.width=48;c.height=32;
    return c.toDataURL();
  });
  const png=Buffer.from(url.split(',')[1],'base64');
  const requests=[];
  let response={contentType:'image/png',body:png};
  await p.route('https://**/*',route=>{
    const r=route.request();
    requests.push({url:r.url(),headers:r.headers()});
    return route.fulfill({headers:{'access-control-allow-origin':'*'},...response});
  });
  const rejected=await p.evaluate(()=>['file:///abc','https://user:secret@gallery.invalid/x','https://127.0.0.1/a',
    'https://localhost/pic','https://x.local/y','https://example.org:8080/a','http://example.org','https://[::1]/','https:///bad.org']
    .filter(x=>remotePictures.address(x)));
  assert.deepEqual(rejected,[]);
  const open=async()=>p.evaluate(text=>loadFile({name:'网络.md',text}),source);
  const badge=q('#paper .image-missing'),menu=q('#picture-menu');
  const click=async()=>{await badge.first().click({button:'right'});await menu.getByText('加载这张网络图片…').click()};
  await open();await click();
  const panel=q('#remote-picture');
  assert.match(await panel.innerText(),/gallery\.invalid/);
  assert.doesNotMatch(await panel.innerText(),/#caption/);
  await k.press('Escape');assert.equal(requests.length,0);
  await click();
  const accept=panel.getByRole('button',{name:'加载图片'});
  await accept.click();
  await p.waitForFunction(()=>document.querySelector('#paper img[src]')||
    document.querySelector('#remote-picture output')?.textContent.includes('无法'));
  assert.equal(await q('#paper img[src]').count(),2,await p.evaluate(()=>document.querySelector('#remote-picture')?.innerText));
  assert.equal(requests.length,1);assert.equal(requests[0].url,path.split('#')[0]);
  assert.equal(requests[0].headers.cookie,undefined);assert.equal(requests[0].headers.referer,undefined);
  assert.equal(await p.evaluate(()=>state.text),source);
  await p.evaluate(()=>draw());
  const [download]=await Promise.all([p.waitForEvent('download'),(async()=>{
    await q('#export').click();await q('#export-html').click();
  })()]);
  const result=await readFile(await download.path(),'utf8');
  assert.ok(result.includes(url)&&!result.includes('gallery.invalid'));
  assert.equal(requests.length,1);
  await q('#paper img').first().click({button:'right'});await menu.getByText('隐藏网络图片').click();
  assert.equal(await badge.count(),2);
  response={contentType:'image/png',body:'<svg></svg>'};
  await click();await accept.click();
  await p.waitForFunction(()=>document.querySelector('#remote-picture output')?.textContent.includes('不一致'));
  await k.press('Escape');assert.equal(await badge.count(),2);
  response={contentType:'image/png',body:png};
  await click();await accept.click();await panel.waitFor({state:'detached'});
  await open();assert.equal(await badge.count(),2);
  assert.equal(requests.length,3);
  const errors=await p.evaluate(async path=>{
    const save=window.fetch,results=[];
    try{
      for(const [type,length] of [['image/svg+xml',22],['image/png',8388609]]){
        window.fetch=async()=>new Response('content',{headers:{'content-type':type,'content-length':length}});
        try{await remotePictures.download(path,new AbortController().signal)}
        catch(e){results.push(e.message)}
      }
    }finally{window.fetch=save}
    return results;
  },path);
  assert.match(errors[0],/只接受/);assert.match(errors[1],/8 MiB/);
  await p.evaluate(()=>{
    window.stopped=0;
    window.fetch=(url,options)=>new Promise((resolve,reject)=>{
      options.signal.onabort=()=>{window.stopped++;reject(Error('cancelled'))};
    });
  });
  await click();await accept.click();await panel.getByText('取消').click();
  assert.equal(await p.evaluate(()=>window.stopped),1);
  assert.equal(await badge.count(),2);
});
console.log('Explicit HTTPS preview with intercepted raster, cancel, cache isolation and offline export OK');
