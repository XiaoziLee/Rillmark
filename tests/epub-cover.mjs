import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const sample=['# 第一章 & 欢迎','正文开头','## 小节','~~~mermaid\ngraph LR; A[打开] --> B[阅读]\n~~~',
  '# 第二章','结束','![保留替代文字](https://invalid.test/path.png)'].join('\n\n');

if(process.env.RILLMARK_VIEW_BOOK)await test(async(p,k,f,q)=>{
  const urls=[];
  p.on('request',r=>{if(!r.url().startsWith('file:'))urls.push(r.url())});
  await p.context().setOffline(true);
  const read=part=>p.goto(pathToFileURL(join(process.env.RILLMARK_VIEW_BOOK,'EPUB',part)).href);
  await read('text/rillmark-cover.xhtml');
  const cover=q('img');
  await cover.evaluate(img=>img.decode());
  // file: resources may taint a canvas. Read the one generated PNG as data
  // for the pixel check without weakening the browser's origin policy.
  const data=await readFile(join(process.env.RILLMARK_VIEW_BOOK,'EPUB/media/rillmark-cover.png'),'base64');
  assert.ok(await p.evaluate(async encoded=>{
    const image=new Image();image.src='data:image/png;base64,'+encoded;await image.decode();
    const ctx=document.createElement('canvas').getContext('2d');
    ctx.drawImage(image,0,0);
    const [r,g,b]=ctx.getImageData(0,0,1,1).data;
    return r>210&&g<70&&b<40;
  },data));
  for(const width of [1000,360]){
    await p.setViewportSize({width,height:720});
    const shown=await cover.evaluate(img=>{
      const b=img.getBoundingClientRect();
      return {width:img.naturalWidth,height:img.naturalHeight,
        fits:b.width>50&&b.height>50&&b.right<=innerWidth+1&&b.bottom<=innerHeight+1&&
          Math.abs(b.height/b.width-1.5)<.01};
    });
    assert.equal(shown.width,1600);assert.equal(shown.height,2400);
    assert.ok(shown.fits,JSON.stringify(shown));
  }
  await read('nav.xhtml');
  await q('nav#toc').getByText('小节',{exact:true}).click();
  await q('img').first().evaluate(img=>img.decode());
  assert.equal(await q('h1').first().evaluate(el=>getComputedStyle(el).color),'rgb(36, 71, 137)');
  assert.match(await q('body').innerText(),/正文开头/);
  await read('nav.xhtml');await q('nav#toc').getByText('第二章',{exact:true}).click();
  await p.waitForURL(/ch002\.xhtml/);
  assert.match(await q('body').innerText(),/结束/);
  assert.deepEqual(urls,[]);
});
else await test(async(p,k,f,q)=>{
  const urls=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))urls.push(r.url())});
  await p.addInitScript(()=>{
    window.sent=[];
    window.ipc={postMessage:text=>sent.push(JSON.parse(text))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const send=(text,documentId)=>p.evaluate(([text,documentId])=>rillNative({
    type:'opened',name:'文稿.md',documentId,text
  }),[text,documentId]);
  const jobs=()=>p.evaluate(()=>sent.filter(msg=>msg.op==='exportDocument'));
  const box=q('#convert-settings'),row=box.locator('.convert-cover');
  const format=box.locator('[name=format]'),input=row.locator('input'),preview=row.locator('img');
  const submit=box.locator('[type=submit]');
  const open=async()=>{
    await q('#export').click();await q('#export-document').click();
    assert.ok(await row.isHidden());await format.selectOption('epub');
    assert.ok(await row.isVisible());assert.ok(await preview.isHidden());
  };
  const image=await p.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=1800;canvas.height=2700;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#ef2e10';ctx.fillRect(0,0,1800,2700);
    ctx.fillStyle='#fff';ctx.fillRect(350,500,1100,250);
    return canvas.toDataURL('image/jpeg').split(',')[1];
  });
  const pick=async()=>{
    await input.setInputFiles({name:'秘密照片.JPG',mimeType:'image/jpeg',buffer:Buffer.from(image,'base64')});
    await preview.waitFor();await preview.evaluate(img=>img.decode());
    assert.match(await row.innerText(),/1600 × 2400/);assert.ok(await submit.isEnabled());
  };
  const remove=row.getByText('移除封面',{exact:true});
  await send(sample,61);await open();
  await input.setInputFiles({name:'伪装.png',mimeType:'image/png',buffer:Buffer.from('<svg><image href="https://invalid.test/a"/></svg>')});
  await row.getByText(/请选择 PNG/).waitFor();
  assert.ok(await submit.isDisabled());assert.ok(await preview.isHidden());
  await remove.click();assert.ok(await submit.isEnabled());
  await pick();
  await box.locator('[name=toc]').check();await box.locator('[name=tocDepth]').fill('2');
  await box.locator('.epub-fields summary').click();
  const publication={author:'小白 & 小黑',publisher:'新园出版社',subtitle:'图文 <样例>',language:'zh-Hans',
    rights:'保留权利',date:'2024-02-29'};
  for(const [key,value] of Object.entries(publication))await box.locator('[name=epub-'+key+']').fill(value);
  await box.locator('.epub-style input').setInputFiles({name:'私人文件.css',mimeType:'text/css',
    buffer:Buffer.from('/* 作者草稿 */ h1 {color:#244789} p {text-indent:2em}')});
  await box.locator('.epub-style').getByText(/2 条规则/).waitFor();
  await box.locator('.convert-presets summary').click();
  await box.locator('.preset-name input').fill('图书');
  await box.locator('[data-preset=add]').click();
  const saved=await p.evaluate(()=>JSON.parse(localStorage.getItem('rillmark.pandoc-presets.v1')));
  assert.deepEqual(saved,[{name:'图书',format:'epub',settings:{tocDepth:2}}]);
  await box.locator('.convert-presets summary').click();
  await submit.click();await box.waitFor({state:'detached'});
  const job=(await jobs()).at(-1);
  assert.equal(job.documentId,61);assert.equal(job.text,sample);
  assert.equal(job.format,'epub');assert.equal(job.diagrams.length,1);
  assert.deepEqual(job.settings,{tocDepth:2,epub:publication,epubStyle:[
    {targets:['h1'],entries:[['color','#244789']]},
    {targets:['p'],entries:[['text-indent','2em']]}
  ]});
  assert.match(job.coverPng,/^iVBORw0KGgo/);assert.ok(!JSON.stringify(job).includes('秘密照片'));
  if(process.env.RILLMARK_TEST_BOOK)
    await writeFile(join(process.env.RILLMARK_TEST_BOOK,'book.json'),JSON.stringify(job),{flag:'wx'});
  await open();await pick();await format.selectOption('docx');assert.ok(await row.isHidden());
  await format.selectOption('epub');assert.ok(await preview.isHidden());
  await pick();await remove.click();assert.ok(await preview.isHidden());
  await pick();await send('# 新稿',62);await box.waitFor({state:'detached'});
  await open();await p.setViewportSize({width:360,height:620});
  assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await submit.click();assert.equal((await jobs()).at(-1).coverPng,undefined);
  assert.deepEqual(urls,[]);
});
