import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(16000);
  const first='\ufeff# 同名🪐\r\n\r\n第一章\r\n\r\n';
  // End the first 2 MiB exactly after "# " in the second heading.
  const before=first+'a'.repeat(32*65536-Buffer.byteLength(first)-6)+'\r\n\r\n';
  const source=before+'# 同名🪐\r\n\r\n## 小节\r\n\r\n海浪\r\n\r\n# 结束\r\n\r\n第三章';
  await p.evaluate(async source=>{
    const file=new File([source],'两岸.md');
    await webOpen(file);
    const last=await readWebPage(file,32);
    const offset=last.text.replaceAll('\r\n','\n').indexOf('海浪');
    if(!await flow.jump({page:32,offset}))throw Error('cannot edit target chapter');
    const save=documentImageExport.save;
    documentImageExport.save=(...args)=>{
      const [article]=args;
      window.chapterText=article.textContent;
      return save(...args);
    };
  },source);
  await k.insertText('未保存的');
  const choose=async()=>{
    await q('#export').click();await q('#export-image').click();
    const name=key=>q('#image-settings [name="'+key+'"]');
    assert.equal(await name('scope').inputValue(),'whole');
    await name('scope').selectOption('chapter');
    await name('format').selectOption('jpeg');
    await name('quality').fill('82');
    await name('width').fill('400');
    await q('#image-settings button[type=submit]').click();
    await q('#chapter-picker option').first().waitFor({state:'attached'});
    assert.match(await q('#chapter-title').textContent(),/导出图片/);
  };
  await choose();await k.press('Escape');
  await q('#chapter-picker').waitFor({state:'detached'});
  assert.ok(await p.evaluate(()=>dirty&&!pageBusy&&pageEdits.size&&!window.chapterText));
  await choose();
  await q('#chapter-picker input').fill('同名');
  await p.waitForFunction(()=>document.querySelectorAll('#chapter-picker option').length===2);
  await q('#chapter-picker select').selectOption('1');
  assert.match(await q('#chapter-picker output').textContent(),/结束/);
  const pending=p.waitForEvent('download');
  await q('#chapter-picker button[type=submit]').click();
  const download=await pending.catch(async error=>{throw Error(error.message+' '+await q('#toast').textContent())});
  assert.equal(download.suggestedFilename(),'两岸-标题2.jpg');
  const bytes=await readFile(await download.path());
  assert.equal(bytes.subarray(0,3).toString('hex'),'ffd8ff');
  const width=await p.evaluate(async url=>{
    const image=new Image();image.src=url;await image.decode();return image.naturalWidth;
  },'data:image/jpeg;base64,'+bytes.toString('base64'));
  assert.equal(width,400);
  const text=await p.evaluate(()=>chapterText);
  assert.match(text,/同名🪐[\s\S]*小节[\s\S]*未保存的海浪/);
  assert.doesNotMatch(text,/第一章|aaaa|结束|第三章/);
  assert.ok(await p.evaluate(()=>dirty&&!pageBusy&&pageEdits.size>0));
  assert.equal(await p.evaluate(()=>Object.values(localStorage).join('').includes('同名🪐')),false);
  await p.evaluate(()=>loadFile({name:'常规.md',text:'# 标题'}));
  await q('#export').click();await q('#export-image').click();
  assert.equal(await q('#image-settings [name=scope]').count(),0);
});
console.log('Long JPEG chapter respects split starts, duplicate titles, descendants, unsaved text and cancellation');
