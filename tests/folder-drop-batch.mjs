import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// The browser supplies only local Files. Hold back each native acknowledgement
// and verify the next file is neither read nor sent until the result arrives.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.sent=[];
    window.reads=[];
    window.ipc={postMessage:raw=>sent.push(JSON.parse(raw))};
    const read=File.prototype.arrayBuffer;
    File.prototype.arrayBuffer=async function(){
      reads.push(this.name);
      if(this.name==='读取失败.md')throw Error('not readable');
      return read.call(this);
    };
    window.dropBatch=(names,huge=false)=>{
      const transfer=new DataTransfer();
      Object.defineProperty(transfer,'effectAllowed',{value:'copy'});
      for(const name of names){
        const bytes=huge?new Uint8Array(4*1024*1024+1):name==='乱码.txt'?new Uint8Array([255]):'\ufeff'+name+'\r\n新稿🌿\r';
        transfer.items.add(new File([bytes],name));
      }
      const event=new Event('drop',{bubbles:true,cancelable:true});
      Object.defineProperty(event,'dataTransfer',{value:transfer});
      document.querySelector('#workspace-name').dispatchEvent(event);
      return event.defaultPrevented;
    };
  });
  const reply=info=>p.evaluate(x=>rillNative(x),info);
  const offers=()=>p.evaluate(()=>sent.filter(m=>m.op==='createEntry'));
  const count=n=>p.waitForFunction(n=>sent.filter(m=>m.op==='createEntry').length===n,n);
  const reads=()=>p.evaluate(()=>window.reads);
  const submit=q('#folder-drop button').last(),dialog=q('#folder-drop');
  const respond=async(index,key)=>{
    const {id,name}=(await offers())[index];
    await reply({type:'entryCreated',id,...(key?{entry:{name,key,folder:false}}:{message:'磁盘同名冲突'})});
  };
  await p.reload();await q('body[data-ready]').waitFor();await q('#workspace').click();
  await reply({type:'folder',root:true,key:'r',name:'工作目录',entries:[
    {key:'existing',name:'已存在.md',folder:false}
  ]});
  await f.fill('未保存的正文');
  await p.evaluate(()=>dropBatch(['甲.md','附件.docx']));
  assert.equal(await dialog.count(),0);
  await p.evaluate(()=>dropBatch(['甲.md','乙.md'],true));
  assert.equal(await dialog.count(),0);
  assert.match(await q('#toast').textContent(),/8 MiB/);
  const names=['A.md','已存在.md','乱码.txt','A.md','冲突.txt','读取失败.md','B.MARKDOWN'];
  assert.ok(await p.evaluate(names=>dropBatch(names),names));
  assert.deepEqual(await dialog.locator('li bdi').allTextContents(),names);
  await k.press('Escape');await dialog.waitFor({state:'detached'});
  assert.deepEqual(await reads(),[]);
  await p.evaluate(names=>dropBatch(names),names);
  await submit.click();await count(1);
  assert.deepEqual(await reads(),['A.md']);
  await respond(0,'a');await count(2);
  assert.deepEqual(await reads(),['A.md','乱码.txt','冲突.txt']);
  await respond(1,null);await count(3);
  await respond(2,'b');
  assert.match(await dialog.locator('small').textContent(),/已复制 2 份，未复制 5 份/);
  assert.deepEqual(await dialog.locator('li span').allTextContents(),
    ['已复制','名称已存在，未复制','请选择 UTF-8 纯文本文稿','名称已存在，未复制',
     '磁盘同名冲突','无法完成复制，请检查文稿和目标目录','已复制']);
  const requests=await offers();
  assert.deepEqual(requests.map(m=>m.name),['A.md','冲突.txt','B.MARKDOWN']);
  for(const req of requests){
    assert.equal(req.action,'import');
    assert.equal(req.key,'r');
    assert.equal(Buffer.from(req.payload.data,'base64').toString(),'\ufeff'+req.name+'\r\n新稿🌿\r');
  }
  await k.press('Escape');await dialog.waitFor({state:'detached'});
  for(const name of ['A.md','B.MARKDOWN','已存在.md'])
    assert.equal(await q('[title="'+name+'"]').count(),1);
  assert.equal(await q('[title="冲突.txt"]').count(),0);
  await p.evaluate(()=>dropBatch(['最后一份.md','不读取.md','也不读取.md']));
  await submit.click();await count(4);
  await k.press('Escape');
  assert.ok(await dialog.isVisible());
  await respond(3,'c');
  assert.match(await dialog.locator('small').textContent(),/已停止.*已复制 1 份，未复制 2 份/);
  assert.equal((await reads()).at(-1),'最后一份.md');
  assert.equal((await offers()).length,4);
  await k.press('Escape');await dialog.waitFor({state:'detached'});
  assert.equal(await q('[title="最后一份.md"]').count(),1);
  assert.ok(await p.evaluate(()=>dirty&&state.text==='未保存的正文'&&!sent.some(m=>
    ['save','saveAs','relocateEntry','trashEntry','openEntry'].includes(m.op))));
  console.log('Bounded serial drops report per-file conflicts and cancellation without rolling back successful copies');
});
