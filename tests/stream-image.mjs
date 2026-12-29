import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(20000);
  const network=[];
  p.on('request',req=>{if(/^https?:/.test(req.url()))network.push(req.url())});
  let downloads=0;
  p.on('download',()=>downloads++);
  await p.evaluate(async()=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=48;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='red';ctx.fillRect(0,0,48,48);
    const header='\ufeff---\r\ntitle: 私密属性\r\n---\r\n\r\n# 岛屿\r\n\r\n![方块]('+canvas.toDataURL()+')\n\n';
    const tail='## 海风\n\n| 甲 | 乙 |\n| --- | --- |\n| 5 | 6 |\n\n$$\n\\frac{1}{2}\n$$\n\n末尾';
    const comments=('<!-- 内部注释 '+'山'.repeat(16000)+' -->\n\n').repeat(48);
    window.sample=header+comments+tail;
    const save=documentImageExport.save;
    documentImageExport.save=(...args)=>{
      const [article]=args;
      window.snapshot={text:article.textContent,headings:article.querySelectorAll('h1,h2').length,
        tables:article.querySelectorAll('table').length,math:article.querySelectorAll('math').length};
      window.drawing=save(...args);
      return window.drawing;
    };
    await webOpen(new File([sample],'海岸.md'));
  });
  assert.ok(await p.evaluate(()=>state.large));
  await k.press('Control+End');
  await p.waitForFunction(()=>flow.cursor().page===flow.store.total-1&&document.querySelector('textarea:focus'));
  await k.insertText('未保存');
  async function edit(){
    await q('#export').click();
    await q('#export-image').click();
    await q('#image-settings [name=width]').fill('480');
  }
  const submit=()=>q('#image-settings [type=submit]').click();
  const unlocked=()=>p.waitForFunction(()=>!pageBusy&&!document.querySelector('#stream-print-progress'));
  await edit();
  const wait=p.waitForEvent('download');
  await submit();
  const file=await wait.catch(async error=>{throw Error(error.message+' '+await q('#toast').textContent())});
  assert.equal(file.suggestedFilename(),'海岸.png');
  const bytes=await readFile(await file.path());
  assert.equal(bytes.subarray(0,3).toString('hex'),'89504e');
  assert.equal(bytes.readUInt32BE(16),480);
  const red=await p.evaluate(async url=>{
    const image=new Image();image.src=url;await image.decode();
    const canvas=document.createElement('canvas');
    canvas.width=image.width;canvas.height=image.height;
    const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
    let red=0;
    for(let i=0;i<pixels.length;i+=4)
      if(pixels[i]>215&&pixels[i+1]<30&&pixels[i+2]<30)red++;
    return red;
  },'data:image/png;base64,'+bytes.toString('base64'));
  assert.ok(red>500,red);
  await unlocked();
  const projection=await p.evaluate(()=>window.snapshot);
  assert.match(projection.text,/未保存/);
  assert.doesNotMatch(projection.text,/私密属性|内部注释/);
  assert.deepEqual([projection.headings,projection.tables,projection.math],[2,1,1]);
  assert.ok(await p.evaluate(()=>dirty&&pageEdits.size>0));
  assert.deepEqual(network,[]);

  // Make the end of rendering deterministic. Cancelling must also stop an
  // asynchronous canvas result that becomes available after the dialog closes.
  await p.evaluate(()=>{
    const original=HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob=function(...args){
      window.resumeImage=()=>{HTMLCanvasElement.prototype.toBlob=original;original.apply(this,args)};
    };
  });
  await edit();await submit();
  await p.waitForFunction(()=>!!window.resumeImage);
  await q('#stream-print-progress button').first().click();
  await unlocked();
  await p.evaluate(async()=>{resumeImage();await drawing});
  assert.equal(downloads,1);
  assert.ok(await p.evaluate(()=>dirty&&pageEdits.size>0));

  await p.evaluate(async()=>{
    const file=new File([sample,'\n\n','独立段落\n\n'.repeat(2400)],'超高.md');
    const start=await readWebPage(file,0);
    browserFile=file;loadFile(start);
  });
  await edit();await submit();
  await p.waitForFunction(()=>document.querySelector('#toast').textContent.includes('过长'));
  await unlocked();
  assert.equal(downloads,1);
  await p.evaluate(()=>{
    const buffer=printBuffer(20,1,true);
    try{buffer.write('<p>文</p><p>文</p>');throw Error('limit ignored')}
    catch(e){if(!e.message.includes('单张图片'))throw e}
  });
});
console.log('Whole long-manuscript PNG, unsaved edits, local image pixels, cancellation and bounds OK');
