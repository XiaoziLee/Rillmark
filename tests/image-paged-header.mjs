import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const file={name:'一.png',mimeType:'image/png',buffer:await readFile('docs/media/Rillmark.png')};
const header='\ufeff---\r\ntypora-root-url: ./站点\r\ntypora-copy-images-to: ./配图\r\n... \r';
const text='\n\n远处正文\n\n![站点](/a.png)\n\n结束\n\n';
const opened={type:'opened',large:true,name:'分册.md',entryKey:'known',documentId:22,
  size:65536*40+Buffer.byteLength(text),page:40,offset:65536*40,
  next:65536*40+Buffer.byteLength(text),text,imageHeader:header};
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    localStorage.setItem('rillmark.images.autoCopy','1');
    localStorage.setItem('rillmark.images.copyAbsolute','1');
    window.requests=[];
    window.ipc={postMessage:raw=>requests.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const read=()=>p.evaluate(()=>[currentImageRoot()??null,imageCopyFolder(),absoluteCopyRequested()]);
  const sent=op=>p.evaluate(op=>requests.filter(m=>m.op===op),op);
  const site=['./站点','配图',false];
  await reply({...opened,documentId:21,page:0,offset:0,next:65536,text:'第一稿',imageHeader:undefined});
  assert.deepEqual(await read(),[null,'assets',true]);
  await reply({...opened,saved:true});
  assert.deepEqual(await read(),site);
  // Resolve a real image request even when the editor is focused on the
  // last page and the immutable first page is outside its window.
  await p.evaluate(()=>{
    void imageView.resolve('/b.png');
    draw(state.text.indexOf('正文')+2);
  });
  const request=(await sent('image')).find(m=>m.path==='/b.png');
  assert.equal(request?.siteRoot,'./站点');
  assert.equal(request?.localPath,undefined);
  assert.equal(request?.entryKey,'known');
  await q('#image-files').setInputFiles(file);
  await p.waitForFunction(()=>requests.some(r=>r.op==='copyImage'));
  const [copy]=await sent('copyImage');
  assert.equal(copy.folder,'配图');assert.ok(!copy.absolute);
  await reply({type:'imageCopy',id:copy.id,relative:'./配图/一.png',absolute:'/private/local/配图/一.png'});
  await p.waitForFunction(()=>state.text.includes('./配图/一.png'));
  assert.equal(await p.evaluate(()=>pageEdits.get(40).text),text.replace('正文','正文![一](./配图/一.png)'));
  await k.press('Control+z');
  await p.waitForFunction(()=>!pageEdits.size);
  assert.deepEqual(await read(),site);
  const override=header.replace('站点','新站').replace('配图','新图');
  const edit={page:0,offset:0,next:65536,text:override,original:header};
  await reply({...opened,recovered:true,documentId:23,patches:[edit]});
  assert.deepEqual(await read(),['./新站','新图',false]);
  await p.evaluate(()=>pageEdits.delete(0));assert.deepEqual(await read(),site);
  await reply({...opened,documentId:24,imageHeader:''});
  assert.deepEqual(await read(),[null,'assets',true]);
  for(const bad of [null,'---\r\ntypora-root-url: ./站点\r\n','---\n'+'长'.repeat(32768)+'\n---\n']){
    await reply({...opened,documentId:25,imageHeader:bad});
    assert.deepEqual(await read(),[null,null,false]);
    await q('#image-files').setInputFiles(file);
    assert.match(await q('#toast').textContent(),/文首图片目录/);
    assert.equal((await sent('copyImage')).length,1);
  }
  await reply({...opened,documentId:26,imageHeader:'---\ntypora-copy-images-to: ../外面\n---\n'});
  assert.equal((await read())[1],null);
});
console.log('Distant save, pending edits, recovery, site-root preview, relative copy and unavailable headers OK');
