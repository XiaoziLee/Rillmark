import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {browserType} from './browser.mjs';

// The browser owns this isolated directory. Only the system chooser is replaced.
// The lock, stream, commits, aborts, and getFile calls go to a real filesystem.
// A temporary profile is needed for WebKit's origin-private filesystem.
const context=await browserType.launchPersistentContext('',{headless:true});
const p=await context.newPage(),k=p.keyboard,f=p.locator('textarea');
// WebKit may reuse origin-private storage even between temporary profiles.
// A run owns only this child directory. Never truncate a previous test file.
const run='copy-'+randomUUID();
try{
  p.setDefaultTimeout(10000);
  await p.addInitScript(()=>{
    window.showSaveFilePicker=async()=>destination;
  });
  // file: origins cannot access private storage. Fulfill a secure local origin
  // entirely in memory without an HTTP server or a network request.
  const path=process.env.RILLMARK_PREVIEW==='1'?'target/preview/index.html':'dist/index.html';
  await p.route('**/*',route=>route.request().url()==='https://rillmark.test/'
    ?route.fulfill({path,contentType:'text/html;charset=utf-8'}):route.abort());
  await p.goto('https://rillmark.test/');await p.waitForSelector('body[data-ready]');
  const prepared=await p.evaluate(async run=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle(run,{create:true});
    const output=name=>dir.getFileHandle(name+'.md',{create:true});
    window.destination=await output('校验稿');
    window.empty=await output('中止');
    const raw=new Blob(['\ufeff序\r\n\r\n','甲🪐\r\n\n'.repeat(260000),
      new Uint8Array([0x80,0xff,0x0d,0x0a,0x31])]);
    window.original=raw;
    await webOpen(new File([raw],'草稿.md'));
    return raw.size;
  },run);
  assert.ok(prepared>2*1024*1024);
  await k.press('Control+Home');await f.waitFor();await k.insertText('前');
  const copy=()=>p.evaluate(async()=>{
    await webCopy.save();
    return [document.querySelector('#toast').textContent,dirty];
  });
  const [receipt,pending]=await copy();
  assert.match(receipt,/已逐字节校验/);assert.equal(pending,true);
  const verify=()=>p.evaluate(async()=>{
    const expected=new Blob([original.slice(0,3),'前',original.slice(3)]);
    const file=await destination.getFile();
    const a=new Uint8Array(await file.arrayBuffer());
    const b=new Uint8Array(await expected.arrayBuffer());
    return a.length===b.length&&a.every((v,i)=>v===b[i]);
  });
  assert.equal(await verify(),true);
  await k.insertText('新');
  assert.match((await copy())[0],/已有内容/);
  assert.equal(await verify(),true);
  const aborted=await p.evaluate(async()=>{
    window.destination=empty;
    const observer=new MutationObserver(()=>{
      const panel=document.querySelector('#web-copy');
      if(panel?.querySelector('progress').value>0)panel.querySelector('button').click();
    });
    observer.observe(document.body,{subtree:true,attributes:true});
    try{await webCopy.save()}finally{observer.disconnect()}
    return [document.querySelector('#toast').textContent,(await empty.getFile()).size,
      dirty,pageEdits.get(0)?.text.slice(0,4)];
  });
  assert.deepEqual(aborted,['已取消另存副本',0,true,'\ufeff前新序']);
}finally{
  try{
    if(!p.isClosed()&&p.url()==='https://rillmark.test/')await p.evaluate(async run=>{
      const root=await navigator.storage.getDirectory();
      try{await root.removeEntry(run,{recursive:true})}
      catch(error){if(error.name!=='NotFoundError')throw error}
    },run);
  }finally{await context.close()}
}
console.log('Real browser file stream, protected existing destination, aborted write and unchanged non-UTF-8 tail OK');
