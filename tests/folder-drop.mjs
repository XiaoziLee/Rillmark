import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const external=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url())});
  await p.addInitScript(()=>{
    window.calls=[];
    window.ipc={postMessage:raw=>calls.push(JSON.parse(raw))};
    window.readCount=0;
    const read=File.prototype.arrayBuffer;
    File.prototype.arrayBuffer=async function(){
      readCount++;
      if(window.frozenRead)await new Promise(resolve=>window.resumeRead=resolve);
      if(window.shortRead)return new ArrayBuffer(1);
      return read.call(this);
    };
    window.offer=(selector,name,content,mode)=>{
      const transfer=new DataTransfer();
      Object.defineProperty(transfer,'effectAllowed',{value:mode});
      for(const filename of [].concat(name)){
        const bytes=Array.isArray(content)?new Uint8Array(content):content;
        transfer.items.add(new File([bytes],filename,{type:'text/markdown'}));
      }
      const fire=type=>{
        const event=new Event(type,{bubbles:true,cancelable:true});
        Object.defineProperty(event,'dataTransfer',{value:transfer});
        document.querySelector(selector).dispatchEvent(event);
        return event.defaultPrevented;
      };
      return [fire('dragover'),fire('drop')];
    };
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(x=>rillNative(x),info);
  await q('#workspace').click();
  await reply({type:'folder',root:true,key:'r',name:'写作',entries:[
    {key:'a',name:'本稿.md',folder:false},
    {key:'sub',name:'索引',folder:true}
  ]});
  await reply({type:'opened',documentId:61,name:'本稿.md',entryKey:'a',text:'\ufeff未改动\r\n'});
  await q('#paper p').first().click();await k.insertText('手写');
  const draft=()=>p.evaluate(()=>[serialized(),dirty,documentId]);
  const source=await draft();
  assert.ok(source[1]);
  const box=q('#folder-drop'),submit=box.locator('button').last(),target='.workspace-folder',title='#workspace-name';
  const content='\ufeff# 书🌿\r\n\r标题\n正文'+'重排🌿\r\n'.repeat(2210),file='新文稿.MD';
  const drop=async(selector=target,name=file,body=content,mode='copyMove')=>{
    const handled=await p.evaluate(args=>offer(...args),[selector,name,body,mode]);
    assert.deepEqual(handled,[true,true]);
  };
  const sent=()=>p.evaluate(()=>calls.filter(c=>c.op==='createEntry'));
  const reads=()=>p.evaluate(()=>readCount);
  const close=async()=>{await k.press('Escape');await box.waitFor({state:'detached'})};
  await drop();
  assert.equal(await box.locator('bdi').textContent(),'写作/索引/'+file);
  assert.equal(await reads(),0);
  assert.equal(await box.locator('button:focus').textContent(),'取消');
  await close();
  await drop('.workspace-file');
  await drop(target,'../escape.md');
  await drop(target,'附件.pdf');
  await drop(target,file,content,'move');
  await drop(target,Array(17).fill(file));
  assert.equal(await box.count(),0);
  assert.equal(await reads(),0);
  await drop(title,'本稿.md');
  await submit.click();assert.match(await box.locator('small').textContent(),/存在/);
  await close();
  assert.equal(await reads(),0);
  await drop();await submit.click();
  assert.ok(await p.evaluate(()=>calls.some(m=>m.op==='listFolder'&&m.key==='sub')));
  assert.equal(await reads(),0);
  await reply({type:'folder',root:false,key:'sub',name:'索引',entries:[]});
  await p.waitForFunction(()=>calls.some(c=>c.op==='createEntry'));
  const [first]=await sent();
  assert.deepEqual(first,{op:'createEntry',id:first.id,key:'sub',documentId:61,
    name:file,action:'import',payload:{size:Buffer.byteLength(content),data:Buffer.from(content).toString('base64')}});
  await reply({type:'entryCreated',id:first.id+1,message:'其他请求'});
  assert.ok(await submit.isDisabled());
  await reply({type:'entryCreated',id:first.id,entry:{name:file,key:'new',folder:false}});
  await box.waitFor({state:'detached'});
  assert.ok(await q('[title="索引/新文稿.MD"]').isVisible());
  assert.deepEqual(await draft(),source);
  for(const invalid of [[255,255],[65,0,66]]){
    await drop(title,'无效.md',invalid);await submit.click();
    await box.locator('small').filter({hasText:'UTF-8'}).waitFor();
    await close();
  }
  await p.evaluate(()=>window.shortRead=true);
  await drop(title);await submit.click();
  await box.locator('small').filter({hasText:'未读完整'}).waitFor();await close();
  await p.evaluate(()=>window.shortRead=false);
  assert.equal((await sent()).length,1);
  await drop(title);await submit.click();
  await p.waitForFunction(()=>calls.filter(c=>c.op==='createEntry').length===2);
  const second=(await sent())[1];
  assert.equal(second.key,'r');
  await reply({type:'entryCreated',id:second.id,message:'名称已存在，请换一个名称'});
  assert.match(await box.locator('small').textContent(),/存在/);await close();
  assert.equal(await q('[title="新文稿.MD"]').count(),0);
  await q('#view').click();await q('#readonly-mode').click();
  await drop(title);
  assert.equal(await box.count(),0);
  await q('#view').click();await q('#readonly-mode').click();
  await p.evaluate(()=>window.frozenRead=true);
  await drop(title);await submit.click();
  await p.waitForFunction(()=>!!window.resumeRead);
  await reply({type:'opened',documentId:62,name:'另一篇.md',text:'下一份'});
  await p.evaluate(()=>resumeRead());
  await box.locator('small').filter({hasText:'变化'}).waitFor();await close();
  assert.equal((await sent()).length,2);
  assert.ok(await p.evaluate(()=>state.text==='下一份'&&!dirty));
  assert.deepEqual(await p.evaluate(()=>calls.filter(c=>['relocateEntry','openEntry','save','saveAs','trashEntry'].includes(c.op))),[]);
  assert.deepEqual(external,[]);
  console.log('Confirmed copy-only folder drops preserve source bytes, active draft and selected destination');
});
