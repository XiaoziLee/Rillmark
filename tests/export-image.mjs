import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

async function settings(q) {
  await q('#export').click();
  await q('#export-image').click();
  await q('#image-settings[open]').waitFor();
}
async function download(p,q,format) {
  const pending=p.waitForEvent('download');
  await q('#image-settings button[type=submit]').click();
  const file=await pending.catch(async error=>{throw Error(error.message+' '+await q('#toast').textContent());});
  assert.equal(file.suggestedFilename(),'未命名.'+(format==='png'?'png':'jpg'));
  const bytes=await readFile(await file.path());
  assert.equal(bytes.subarray(0,3).toString('hex'),format==='png'?'89504e':'ffd8ff');
  return p.evaluate(async data=>{
    const image=new Image();
    image.src=data;
    await image.decode();
    const canvas=document.createElement('canvas');
    const width=canvas.width=image.width,height=canvas.height=image.height;
    const ctx=canvas.getContext('2d');
    ctx.drawImage(image,0,0);
    const pixels=ctx.getImageData(0,0,width,height).data;
    let red=0,ink=0;
    for (let i=0;i<pixels.length;i+=4) {
      if (pixels[i]>215&&pixels[i+1]<30&&pixels[i+2]<30) red++;
      if (Math.abs(pixels[i+1]-pixels[1])>95) ink++;
    }
    return {width,height,red,ink,paper:[...pixels.subarray(0,4)]};
  },'data:image/'+format+';base64,'+bytes.toString('base64'));
}
await test(async(p,k,field,q)=>{
  const requests=[];
  p.on('request',req=>{if (/^(?:https?|file):/.test(req.url())) requests.push(req.url());});
  const png=await p.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=40;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='red';ctx.fillRect(0,0,40,40);
    return canvas.toDataURL();
  });
  const text=['---\ntitle: 保密\n---','# 未保存 & 示例','- [x] 甲\n- [ ] 乙','![本地]('+png+')',
    '| 标题 | 另一栏 |\n| --- | --- |\n| A | B |','$$\n\\frac{1}{2}\n$$',
    '~~~mermaid\ngraph LR; A[开始] --> B[结束]\n~~~',
    '![远程](https://example.invalid/image.png)','<script>window.compromised=true</script>'].join('\n\n');
  await field.fill(text);
  await settings(q);
  const input=name=>q('#image-settings [name='+name+']');
  assert.ok(await input('quality').isDisabled());
  await input('width').fill('400');
  await input('font').fill('16');
  const first=await download(p,q,'png');
  assert.equal(first.width,400);
  assert.ok(first.height>300&&first.ink>4000&&first.red>=1500,JSON.stringify(first));
  assert.deepEqual(first.paper,[255,255,255,255]);
  await settings(q);
  await input('format').selectOption('jpeg');
  await input('scale').selectOption('2');
  await input('quality').fill('94');
  await input('theme').selectOption('night');
  assert.match(await q('#image-settings [role=status]').textContent(),/800/);
  const second=await download(p,q,'jpeg');
  assert.equal(second.width,800);
  assert.equal(second.height,first.height*2);
  assert.ok(second.red>5000&&second.ink>6000&&second.paper[1]<45,JSON.stringify(second));
  assert.ok(await p.evaluate(()=>dirty&&!state.raw&&!window.compromised));
  assert.equal(await field.inputValue(),text);
  assert.deepEqual(requests,[]);
  await settings(q);
  await input('defaults').click();
  assert.equal(await input('format').inputValue(),'png');
  assert.ok(await input('quality').isDisabled());
  await input('width').fill('250');
  await q('#image-settings button[type=submit]').click();
  assert.ok(await q('#image-settings').isVisible());
  await k.press('Escape');
  assert.ok(await q('#image-settings').isHidden());
},{width:360,height:560});

await test(async(p,k,field,q)=>{
  const checks=await p.evaluate(()=>{
    const base={format:'png',width:2400,font:18,quality:90,scale:1,theme:'default'};
    return [[{},10000],[{},10000.1],[{width:320},16385],[{scale:4},100],
      [{theme:'url(bad)'},100],[{format:'svg'},100],[{font:NaN},100],[{quality:101},100]].map(([change,h])=>{
      try{return documentImageExport.dimensions({...base,...change},h);}catch{return false;}
    });
  });
  assert.deepEqual(checks,[{w:2400,h:10000},false,false,false,false,false,false,false]);
  const files=[];
  p.on('download',file=>files.push(file));
  await q('#source').click();
  await field.fill('段落\n\n'.repeat(400));
  await settings(q);
  await q('#image-settings button[type=submit]').click();
  await p.waitForFunction(()=>document.querySelector('#toast').textContent.includes('图片过长'));
  assert.ok(await q('#export').isEnabled());
  assert.deepEqual(files,[]);
});

await test(async(p,k,field,q)=>{
  await p.addInitScript(()=>{
    window.exports=[];
    window.ipc={postMessage(raw){
      const msg=JSON.parse(raw);
      if (msg.op==='exportImage') window.exports.push(msg);
    }};
  });
  await p.reload();
  await q('body[data-ready]').waitFor();
  await p.evaluate(()=>rillNative({type:'opened',documentId:9,name:'原文.md',text:'# 第一段'}));
  await settings(q);
  await q('#image-settings button[type=submit]').click();
  await p.waitForFunction(()=>window.exports.length===1);
  const [saved]=await p.evaluate(()=>window.exports);
  assert.deepEqual(Object.keys(saved).sort(),['data','documentId','format','op']);
  assert.equal(saved.documentId,9);
  assert.equal(saved.format,'png');
  assert.equal(Buffer.from(saved.data,'base64').subarray(0,3).toString('hex'),'89504e');
  // File switches during encoding must not save the first page under the next document ID.
  await p.evaluate(()=>{
    const encode=HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob=function(cb,...args){
      encode.call(this,blob=>{window.release=()=>cb(blob);},...args);
    };
  });
  await settings(q);
  await q('#image-settings button[type=submit]').click();
  await p.waitForFunction(()=>window.release);
  await p.evaluate(()=>{
    rillNative({type:'opened',documentId:10,name:'相邻.md',text:'下一份'});
    window.release();
  });
  await p.waitForFunction(()=>!document.querySelector('#export').disabled);
  assert.equal(await p.evaluate(()=>window.exports.length),1);
});
