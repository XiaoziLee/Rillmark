// Unix desktop integration. Run as a non-root user with the document_io
// example built. All paths and permission changes belong to its TempDir.
import {test} from '../browser.mjs';
import {readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import assert from 'node:assert/strict';

assert.ok(process.getuid?.()>0,'requires a non-root Unix account');
const buffer=await readFile('docs/media/Rillmark.png');
const file={name:'截图.png',mimeType:'image/png',buffer};
const source='\ufeff前言\r\n\r\n下一段\r原行\n';
const proc=spawn('native/target/debug/examples/document_io',[],{stdio:['pipe','pipe','inherit']});
const done=once(proc,'exit');
const lines=createInterface({input:proc.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
let generation=0;
async function send(msg){
  proc.stdin.write(JSON.stringify({documentId:generation,...msg})+'\n');
  const row=await lines.next();
  assert.equal(row.done,false);
  const reply=JSON.parse(row.value);
  assert.equal(reply.failure,undefined);
  if(reply.type==='opened')generation=reply.documentId;
  return reply;
}
try{
  await test(async(p,k,f,q)=>{
    await p.addInitScript(()=>{
      localStorage.setItem('rillmark.images.autoCopy','1');
      window.queue=[];
      window.ipc={postMessage:raw=>{
        const m=JSON.parse(raw);
        if(['copyImage','save'].includes(m.op))queue.push(m);
      }};
    });
    await p.reload();await q('body[data-ready]').waitFor();
    const open=async msg=>p.evaluate(reply=>{rillNative(reply);draw(2)},await send(msg));
    await open({op:'init',text:source});
    const insert=n=>q('#image-files').setInputFiles(Array(n).fill(file));
    const receive=async(op,denied=false)=>{
      await p.waitForFunction(()=>queue.length);
      const request=await p.evaluate(()=>queue.shift());
      assert.equal(request.op,op);
      return send({...request,denied});
    };
    const deliver=reply=>p.evaluate(async msg=>{
      rillNative(msg);await new Promise(ok=>requestAnimationFrame(ok));
    },reply);
    const inspect=async(names,text=source)=>{
      assert.deepEqual(await send({op:'images'}),names.map(name=>[name,true]).sort());
      assert.deepEqual(await send({op:'check',text}),{length:Buffer.byteLength(text),firstDifference:null});
      assert.deepEqual(await p.evaluate(()=>[queue.length,!!document.querySelector('#picture-transfer')]),[0,false]);
    };
    const before=async()=>assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[source,false]);
    await insert(1);await deliver(await receive('copyImage',true));
    assert.match(await q('#toast').textContent(),/权限/);
    await before();await inspect([]);
    await insert(2);await deliver(await receive('copyImage'));
    await deliver(await receive('copyImage',true));
    assert.match(await q('#picture-transfer').textContent(),/已复制 1 \/ 2 张.*权限/);
    await before();
    await q('#picture-transfer button').first().click();
    assert.match(await q('#toast').textContent(),/保留在磁盘上/);
    await before();await inspect(['截图.png']);
    // Undo after the disk write but before its asynchronous acknowledgement.
    await f.focus();await k.insertText('新');
    await insert(2);const late=await receive('copyImage');
    await k.press('Control+z');
    assert.match(await q('#toast').textContent(),/磁盘/);
    await deliver(late);
    assert.equal(await f.inputValue(),'前言新');
    await inspect(['截图.png','截图-2.png']);
    await k.press('Control+z');await before();
    await insert(2);await deliver(await receive('copyImage'));
    await deliver(await receive('copyImage',true));
    await before();
    assert.deepEqual(await send({op:'images'}),['截图.png','截图-2.png','截图-3.png'].map(name=>[name,true]).sort());
    await q('#insert-copied').click();
    const accepted=await p.evaluate(()=>serialized());
    assert.equal(await p.evaluate(()=>dirty),true);
    await k.press('Control+z');await before();
    await inspect(['截图.png','截图-2.png','截图-3.png']);
    await k.press('Control+y');
    assert.equal(await p.evaluate(()=>serialized()),accepted);
    const saved=await p.evaluate(()=>serialized());
    assert.ok(saved.includes('./assets/截图-3.png')&&saved.endsWith('\r\n\r\n下一段\r原行\n'));
    await k.press('Control+s');await deliver(await receive('save'));
    const names=['截图.png','截图-2.png','截图-3.png'];
    await inspect(names,saved);
    await open({op:'open'});
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[saved,false]);
    await inspect(names,saved);
  });
  console.log('Read-only and partial copies, cancellation after writing, retry, save, reopen and exact PNG and Markdown bytes OK');
}finally{
  proc.stdin.end();assert.deepEqual(await done,[0,null]);
}
