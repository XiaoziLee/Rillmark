import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(20000);
  const png=await p.evaluate(()=>{
    const c=document.createElement('canvas');c.width=14;c.height=6;return c.toDataURL();
  });
  const url='https://gallery.invalid/art.png?size=14',requests=[];
  await p.route('https://**/*',route=>{
    requests.push(route.request().url());
    return route.fulfill({contentType:'image/png',body:Buffer.from(png.split(',')[1],'base64'),headers:{'access-control-allow-origin':'*'}});
  });
  const opening='# 笔记\n\n![插图]('+url+' "例图")\n\n';
  const last='<img src="'+url+'" alt="尾图" width="77">\n\n![跳过](https://gallery.invalid/other.png)';
  const input=opening+'x'.repeat(2140000)+'\n\n'+last;
  const pick=p.waitForEvent('filechooser');
  await q('#open').click();
  await (await pick).setFiles({name:'图册.md',mimeType:'text/markdown',buffer:Buffer.from(input)});
  await q('#paper.continuous .image-missing').first().click({button:'right'});
  await q('#picture-menu').getByText('加载这张网络图片…').click();
  assert.deepEqual(requests,[]);
  await q('#remote-picture').getByRole('button',{name:'加载图片'}).click();
  await q('#paper img[src]').first().waitFor();
  assert.deepEqual(requests,[url]);
  const saving=p.waitForEvent('download');
  await q('#export').click();
  assert.match(await q('#export-stream-html').getAttribute('title'),/跨区段的公式编号/);
  assert.match(await q('#export-stream-images').getAttribute('title'),/已确认加载的网络图片.*导出不联网/);
  await q('#export-stream-images').click();
  await q('#stream-source-continue').click();
  const html=await readFile(await (await saving).path(),'utf8');
  assert.deepEqual(html.match(/.{0,32}(?:gallery\.invalid|data-path|(?:src|href)=["']https?:\/\/).{0,54}/g),null);
  assert.deepEqual(await p.evaluate(html=>{
    const doc=new DOMParser().parseFromString(html,'text/html');
    return [...doc.images].map(n=>[n.alt,n.title,n.getAttribute('width'),n.getAttribute('src')]);
  },html),[['插图','例图',null,png],['尾图','','77',png]]);
  const check=await p.evaluate(async({last,url})=>{
    async function project(embed,printing){
      let part='';
      const exporter=streamHtml('图册','',chunk=>part+=chunk,embed,()=>{},false,printing);
      await exporter.project({text:last});
      return [exporter.images,exporter.included,part.includes('loading="lazy"'),part.includes('gallery.invalid')];
    }
    const disabled=await project(false,false),print=await project(true,true);
    remotePictures.forget(url);
    return [disabled,print,await project(true,false),pageEdits.size];
  },{last,url});
  assert.deepEqual(check,[[2,0,false,false],[1,1,false,false],[2,0,false,false],0]);
  assert.deepEqual(requests,[url]);
});
console.log('Single reviewed HTTPS preview across long manuscripts, offline embed, print, omission and revocation OK');
