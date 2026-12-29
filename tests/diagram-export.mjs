import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const graph='graph LR; A[开始] --> B{是否通过}; B -->|是| C([完成])';
const source='~~~mermaid\n'+graph+'\n~~~';
await test(async(p,k,f,q)=>{
  const external=[];
  p.on('request',request=>{if(/^https?:|^file:/.test(request.url()))external.push(request.url())});
  await p.evaluate(text=>loadFile({name:'设计.md',text}),source);
  const size=await q('.diagram-flow').evaluate(svg=>[svg.width.baseVal.value,svg.height.baseVal.value]);
  for(const format of ['svg','png','jpeg']){
    const pending=p.waitForEvent('download');
    await q('.diagram-export').selectOption(format);
    const download=await pending;
    assert.equal(download.suggestedFilename(),'设计-图表.'+(format==='jpeg'?'jpg':format));
    const bytes=await readFile(await download.path());
    if(format==='svg'){
      const text=bytes.toString('utf8');
      assert.match(text,/^<svg xmlns=/);
      assert.match(text,/开始/);
      assert.doesNotMatch(text,/<script|<style|<image|<use|<foreignObject|href=|<button/i);
    }else{
      assert.equal(bytes.subarray(0,3).toString('hex'),format==='png'?'89504e':'ffd8ff');
      const metadata=await p.evaluate(async src=>{
        const img=new Image();img.src=src;await img.decode();
        const canvas=document.createElement('canvas');
        canvas.width=img.width;canvas.height=img.height;
        const ctx=canvas.getContext('2d');
        ctx.drawImage(img,0,0);
        const data=ctx.getImageData(0,0,img.width,img.height).data;
        return {size:[img.width,img.height],nonblank:data.some(channel=>channel<100),
          background:[...data.slice(0,4)].every(channel=>channel>248)};
      },'data:image/'+format+';base64,'+bytes.toString('base64'));
      assert.deepEqual(metadata,{size:size.map(n=>n*2),nonblank:true,background:true});
    }
    assert.ok(await p.evaluate(s=>serialized()===s&&!dirty,source));
  }
  assert.deepEqual(external,[]);
  await q('.diagram-toggle').click();
  assert.equal(await q('.diagram-export').count(),0);
  await q('.diagram-toggle').click();
  await q('.diagram-node').first().click();
  await f.fill('~~~mermaid\ngraph TD; A -->\n~~~');
  assert.equal(await q('.diagram-export').count(),0);
},{width:360,height:560});
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.exports=[];
    window.ipc={postMessage(raw){
      const msg=JSON.parse(raw);
      if(msg.op==='exportDiagram')window.exports.push(msg);
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(text=>window.rillNative({type:'opened',documentId:78,name:'设计.md',text}),source);
  for(const format of ['svg','png','jpeg']){
    await q('.diagram-export').selectOption(format);
    await p.waitForFunction(type=>window.exports.at(-1)?.format===type,format);
  }
  const output=await p.evaluate(()=>window.exports);
  assert.deepEqual(output[0],{op:'exportDiagram',format:'svg',language:'mermaid',source:graph+'\n',documentId:78});
  assert.match(output[1].data,/^iVBORw0KGgo/);
  assert.match(output[2].data,/^\/9j\//);
  await p.evaluate(()=>{
    const select=document.querySelector('.diagram-export');
    select.value='png';
    select.dispatchEvent(new Event('change'));
    window.rillNative({type:'opened',documentId:79,name:'other.md',text:'# 不应收到上一张图'});
  });
  await p.waitForFunction(()=>document.getElementsByTagName('h1').length===1);
  assert.equal(await p.evaluate(()=>window.exports.length),3);
});
console.log('Vector and raster downloads, offline pixels, document-scoped native requests and cancellation OK');
