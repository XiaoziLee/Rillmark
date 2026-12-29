import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.outgoing=[];window.reads=0;
    window.ipc={postMessage:raw=>outgoing.push(JSON.parse(raw))};
    const read=FileReader.prototype.readAsDataURL;
    FileReader.prototype.readAsDataURL=function(file){
      reads++;
      return read.call(this,file);
    };
  });
  const network=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url());});
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const sent=()=>p.evaluate(()=>outgoing.filter(m=>m.op==='importDropped'));
  const box=q('#import-settings'),submit=box.locator('button[type=submit]');
  const drop=(names,bytes=7)=>p.evaluate(({names,bytes})=>{
    const dt=new DataTransfer();
    for(const name of names) {
      const data=bytes===7?new Uint8Array([0x50,0x4b,3,4,0xff,0,1]):new Uint8Array(bytes);
      dt.items.add(new File([data],name));
    }
    document.querySelector('#paper').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));
  },{names,bytes});
  await reply({type:'opened',documentId:5,name:'当前文稿.md',text:''});
  await f.fill('未保存的本地内容');
  await drop(['示例.docx','图片.png']);
  assert.match(await q('#toast').innerText(),/只拖入一份/);
  await drop(['空白.tex'],0);
  assert.match(await q('#toast').innerText(),/非空文稿/);
  await drop(['过大.rtf'],16*1024*1024+1);
  assert.match(await q('#toast').innerText(),/16 MiB/);
  for(const ext of ['docx','odt','epub','RTF','tex','ltx','latex','rst','rest','org','wiki','mediawiki','dokuwiki','textile','opml']){
    const name='内容 <img src=x>.'+ext;
    await drop([name]);
    assert.equal(await box.locator('strong').textContent(),name);
    assert.equal(await box.locator('img').count(),0);
    await k.press('Escape');
  }
  assert.equal(await p.evaluate(()=>reads),0);
  assert.deepEqual(await sent(),[]);
  assert.equal(await f.inputValue(),'未保存的本地内容');
  await drop(['电脑 笔记.docx']);
  assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await submit.click();
  await p.waitForFunction(()=>outgoing.some(m=>m.op==='importDropped'));
  assert.deepEqual(await sent(),[{op:'importDropped',name:'电脑 笔记.docx',data:'UEsDBP8AAQ==',documentId:5}]);
  await reply({type:'cancelled'});
  assert.ok(await p.evaluate(()=>dirty&&!switching&&!document.body.inert));
  assert.equal(await f.inputValue(),'未保存的本地内容');
  await drop(['稿件.RTF']);await submit.click();
  await p.waitForFunction(()=>outgoing.filter(m=>m.op==='importDropped').length===2);
  await reply({type:'openingFile',id:7});
  await reply({type:'opened',documentId:6,imported:true,name:'稿件 · 导入.md',text:'# 新文稿'});
  assert.ok(await p.evaluate(()=>dirty&&fileInfo.imported&&!switching));
  await q('#save').click();
  assert.equal(await p.evaluate(()=>outgoing.at(-1).op),'saveAs');
  await reply({type:'cancelled'});
  await drop(['切换前.odt']);
  await reply({type:'opened',documentId:7,name:'另一篇.md',text:'保留正文'});
  assert.ok(await box.isHidden());
  assert.equal((await sent()).length,2);
  assert.deepEqual(network,[]);
},{width:350,height:510});
