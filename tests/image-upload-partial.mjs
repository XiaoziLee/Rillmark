import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';
const buffer=await readFile('docs/media/Rillmark.png');
const files=['一','二','三','四'].map(name=>({name:name+'.png',mimeType:'image/png',buffer}));
await test(async(p,k,f,q)=>{
  const network=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
  await p.addInitScript(()=>{
    window.jobs=[];
    window.ipc={postMessage:raw=>{
      const m=JSON.parse(raw);
      if(m.op==='uploadImage')jobs.push(m.id);
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const start=async()=>{
    await p.evaluate(()=>{rillNative({type:'opened',documentId:6,name:'稿.md',text:'\ufeff甲乙\r\n',size:11});draw(1)});
    await q('#view').click();await q('#enable-image-host').click();
    await q('#image-host button').last().click();await f.focus();
  };
  const choose=()=>q('#image-files').setInputFiles(files);
  let n=0;
  const reply=async info=>{
    await p.waitForFunction(count=>jobs.length===count,++n);
    await p.evaluate(data=>rillNative({type:'uploadedImage',id:jobs.at(-1),...data}),info);
  };
  const url=i=>'https://example.invalid/'+i+'.png';
  const accept=q('#insert-uploaded');
  const partial=async()=>{
    await choose();
    await reply({url:url(1)});await reply({url:url(2)});
    await reply({message:'第三张失败'});
    await accept.waitFor();
    assert.match(await q('#picture-transfer').textContent(),/已上传 2 \/ 4 张.*第三张失败/);
    assert.equal(await p.evaluate(()=>jobs.length),n);
  };
  await start();await partial();
  assert.equal(await p.evaluate(()=>dirty),false);
  await p.setViewportSize({width:360,height:520});
  assert.ok(await accept.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return r.right<=innerWidth&&r.left>=0&&document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===el;
  }));
  await accept.click();
  const both='![一]('+url(1)+')\n\n![二]('+url(2)+')';
  assert.equal(await p.evaluate(()=>state.text),'甲'+both+'乙\n');
  await k.press('Control+z');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),['\ufeff甲乙\r\n',false]);
  await p.setViewportSize({width:1040,height:800});
  await p.evaluate(()=>draw(1));
  await partial();await k.press('Escape');
  assert.equal(await accept.count(),0);
  assert.ok(await p.evaluate(()=>!dirty));
  await partial();await f.focus();await k.insertText('新');
  assert.equal(await accept.count(),0);
  assert.equal(await p.evaluate(()=>state.text),'甲新乙\n');
  await partial();
  await f.evaluate(el=>el.setSelectionRange(0,0));await accept.click();
  assert.equal(await p.evaluate(()=>state.text),'甲新乙\n');
  await partial();await p.evaluate(()=>imageHost.disable());
  assert.equal(await accept.count(),0);
  await start();await partial();
  await p.evaluate(()=>rillNative({type:'opened',documentId:7,name:'另一稿.md',text:'丙',size:3}));
  assert.equal(await accept.count(),0);
  assert.equal(await p.evaluate(()=>state.text),'丙');
  assert.equal(await p.evaluate(()=>jobs.length),n);
  assert.deepEqual(network,[]);
});
console.log('Only confirmed completed uploads enter Markdown, without retry, stale selection or extra network calls');
