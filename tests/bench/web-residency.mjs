// Run separately. Measures the Chromium process group, never the user's browser.
// Keep expected bytes independent of the editor's offsets and Blob assembly.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {createReadStream} from 'node:fs';
import {mkdtemp,open,rm,stat} from 'node:fs/promises';
import {tmpdir,cpus} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';

const ui=resolve(process.argv[2]||'target/preview/index.html');
const sizes=process.argv.slice(3).map(Number);
if(!sizes.length)sizes.push(128,1024);
assert.ok(sizes.every(n=>Number.isInteger(n)&&n>=4&&n<=1024));
const MiB=1024*1024;
const hash=()=>createHash('sha256');
async function digest(path){
  const h=hash();
  for await(const chunk of createReadStream(path))h.update(chunk);
  return h.digest('hex');
}
async function fixture(path,bytes){
  const start='\ufeff'+'x'.repeat(4096),token='👩🏽‍💻',extra='新输入🌿';
  const end=Buffer.from('尾部 e\u0301 🌏\r\n结束');
  const source=hash().update(start+token),edited=hash().update(start+extra);
  const file=await open(path,'wx');
  const block=Buffer.alloc(MiB,120);
  block.write('y'.repeat(75000)+'末尾\r\n混合\r换行\n\n'+'正文🌏\r\n\n'.repeat(73000));
  block.write('\r\n\r\n',block.length-4);
  new TextDecoder('utf-8',{fatal:true}).decode(block);
  try{
    await file.writeFile(start+token);
    let left=bytes-Buffer.byteLength(start+token)-end.length;
    for(let i=0;left>0;i++){
      // Each chunk has a distinct marker so reorderings also change the digest.
      block.write(String(i).padStart(8,'0'),50000);
      const part=block.subarray(0,Math.min(left,block.length));
      source.update(part);edited.update(part);
      await file.writeFile(part);left-=part.length;
    }
    await file.writeFile(end);
    await file.sync();
  }finally{await file.close()}
  assert.equal((await stat(path)).size,bytes);
  return {extra,source:source.update(end).digest('hex'),edited:edited.update(end).digest('hex'),
    editedBytes:bytes+Buffer.byteLength(extra)-Buffer.byteLength(token)};
}
async function measure(browser,p){
  const root=await browser.newBrowserCDPSession(),tab=await p.context().newCDPSession(p);
  const samples=[],start=performance.now();
  let phase='idle',stop=false;
  async function sample(){
    const at=performance.now(),stage=phase;
    const [{processInfo},heap,dom]=await Promise.all([
      root.send('SystemInfo.getProcessInfo'),tab.send('Runtime.getHeapUsage'),tab.send('Memory.getDOMCounters')]);
    const pids=[...new Set(processInfo.map(x=>x.id).filter(n=>Number.isSafeInteger(n)&&n>0))];
    assert.ok(pids.length);
    const {stdout}=await promisify(execFile)('/bin/ps',['-p',pids.join(','),'-o','pid=,rss=']);
    const rows=stdout.trim().split('\n').map(s=>s.trim().split(/\s+/).map(Number));
    assert.ok(rows.every(([id,rss])=>pids.includes(id)&&Number.isFinite(rss)));
    samples.push({ms:Math.round(at-start),phase:stage,processes:rows.length,listed:pids.length,
      rssKiB:rows.reduce((n,row)=>n+row[1],0),heap:heap.usedSize,
      backing:heap.backingStorageSize,embedder:heap.embedderHeapUsedSize,nodes:dom.nodes});
  }
  await sample();
  const sampling=(async()=>{while(!stop){await delay(180);if(!stop)await sample()}})();
  sampling.catch(()=>{});
  return {samples,phase(name){phase=name},async finish(){stop=true;await sampling;await sample()}};
}
async function run(mib){
  const dir=await mkdtemp(join(tmpdir(),'rillmark-resident-')),path=join(dir,'大文稿.md');
  let browser;
  try{
    const bytes=mib*MiB,expected=await fixture(path,bytes);
    browser=await chromium.launch();
    const p=await browser.newPage({viewport:{width:1040,height:800},acceptDownloads:true});
    p.setDefaultTimeout(30000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.goto(pathToFileURL(ui).href);
    await p.waitForSelector('body[data-ready]');
    const probe=await measure(browser,p);
    try{
      probe.phase('open');
      const choice=p.waitForEvent('filechooser');
      await p.locator('#open').click();
      await (await choice).setFiles(path);
      await p.waitForFunction(size=>state.large&&browserFile?.size===size&&paper.querySelector('.flow-run'),bytes);
      const key=p.keyboard;
      await key.press('Control+Home');await p.waitForFunction(()=>!!active?.field);
      await key.press('Control+/');
      await p.waitForFunction(()=>state.raw&&active.field.value.length===4096);
      await p.evaluate(()=>active.field.setSelectionRange(4096,4096));
      probe.phase('scroll');
      await p.locator('#scroll').hover();
      let top=await p.evaluate(()=>scrollPane.scrollTop);
      for(let i=0;i<15;i++){
        await p.mouse.wheel(0,830);
        await p.waitForFunction(prev=>scrollPane.scrollTop>prev,top);
        top=await p.evaluate(()=>scrollPane.scrollTop);
      }
      await p.waitForFunction(()=>active?.field===document.activeElement&&
        active.field.getBoundingClientRect().bottom<scrollPane.getBoundingClientRect().top&&
        blocks[blocks.indexOf(active.block)+1]?.start>active.end);
      probe.phase('edit');
      await key.press('Delete');await p.waitForFunction(()=>dirty&&pageEdits.size===1);
      await key.press('Control+z');await p.waitForFunction(()=>!dirty&&!pageEdits.size);
      await key.press('Control+y');await p.waitForFunction(()=>dirty&&pageEdits.size===1);
      await key.insertText(expected.extra);
      await p.waitForFunction(text=>sortedPatches()[0]?.text.includes(text),expected.extra);
      probe.phase('download');
      const ready=p.waitForEvent('download',{timeout:120000});
      await p.locator('#save').click();
      const dl=await ready;
      const saved=await dl.path();
      assert.equal((await stat(saved)).size,expected.editedBytes);
      probe.phase('verify');
      assert.equal(await digest(saved),expected.edited);
      assert.equal(await digest(path),expected.source);
      assert.equal(await p.evaluate(()=>dirty),true);
      assert.deepEqual(errors,[]);
      return {bytes,chromium:browser.version(),wheelSteps:15,scrollTop:top,...expected,samples:probe.samples};
    }finally{await probe.finish()}
  }finally{try{await browser?.close()}finally{await rm(dir,{recursive:true,force:true})}}
}
const result={system:process.platform+' '+process.arch,cpu:cpus()[0].model,sha256:await digest(ui),runs:[]};
for(const n of sizes)result.runs.push(await run(n));
assert.equal(await digest(ui),result.sha256,'UI changed mid-run');
console.log(JSON.stringify(result,null,2));
