import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {browserType} from './browser.mjs';

// Exercise a real FileSystemWritableFileStream and read the result back
// independently. WebKit needs a temporary persistent profile for OPFS.
const context=await browserType.launchPersistentContext('',{headless:true});
const run='stream-'+randomUUID();
try{
  const p=await context.newPage();
  const path=process.env.RILLMARK_PREVIEW==='1'?'target/preview/index.html':'dist/index.html';
  await p.route('**/*',route=>route.request().url()==='https://rillmark.test/'
    ?route.fulfill({path,contentType:'text/html;charset=utf-8'}):route.abort());
  await p.goto('https://rillmark.test/');await p.waitForSelector('body[data-ready]');
  const results=await p.evaluate(async run=>{
    const root=await navigator.storage.getDirectory();
    // This test owns only a fresh randomized subdirectory.
    const dir=await root.getDirectoryHandle(run,{create:true});
    try{
      const handle=await dir.getFileHandle('校验稿.html',{create:true});
      const parts=['<!doctype html>\n<h1>标题</h1>\n<pre>','🌅'.repeat(660000),'中文'.repeat(725),'</pre>'];
      let cancel=false,closed=0;
      const check=()=>{if(cancel)throw new DOMException('已取消','AbortError')};
      const commit=()=>closed++;
      const writer=()=>streamWebWriter(handle,'.html',check);
      const sink=await writer();
      await sink.write(parts[0]);
      cancel=true;
      let interrupted;
      try{await sink.finish(commit)}
      catch(error){interrupted=error.name;await sink.abort()}
      const empty=(await handle.getFile()).size;
      cancel=false;
      const retry=await writer();
      for(const chunk of parts)await retry.write(chunk);
      const success=await retry.finish(commit);
      let protectedExisting;
      try{
        const other=await writer();
        await other.abort();
      }catch(error){protectedExisting=error.message}
      const file=await handle.getFile();
      const bytes=new Uint8Array(await file.arrayBuffer());
      const expected=new TextEncoder().encode(parts.join(''));
      const exact=bytes.length===expected.length&&bytes.every((b,i)=>b===expected[i]);
      return {interrupted,empty,success,closed,exact,protectedExisting};
    }finally{await root.removeEntry(run,{recursive:true})}
  },run);
  assert.equal(results.interrupted,'AbortError');
  assert.equal(results.empty,0);
  assert.equal(results.closed,1);
  assert.match(results.success,/已分块校验全文/);
  assert.match(results.protectedExisting,/以免覆盖/);
  assert.equal(results.exact,true);
}finally{await context.close()}
console.log('Real browser export stream cancels, retries on the same target and preserves verified UTF-8 output');
