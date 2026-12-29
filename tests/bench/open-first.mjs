// Check whether a slow first projection persists under interleaved load.
// Use the continuous.mjs row format in memory to isolate the rendering path.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {loadavg} from 'node:os';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const paths=process.argv.slice(2).map(file=>resolve(file));
assert.equal(paths.length,2,'node tests/bench/open-first.mjs previous.html current.html');
const viewport={width:1040,height:800};
const builds=await Promise.all(paths.map(async file=>({
  sha256:createHash('sha256').update(await readFile(file)).digest('hex'),runs:[]
})));
const order=[0,1,1,0,1,0,0,1,0,1,1,0];
let version;
for(const index of order){
  const browser=await chromium.launch();
  try{
    version=browser.version();
    const p=await browser.newPage({viewport});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.goto(pathToFileURL(paths[index]).href);
    await p.waitForSelector('body[data-ready]');
    const sample=await p.evaluate(async()=>{
      const intro=' **加粗** 中文 🌏 ';
      const filler='a'.repeat(1024-6-new TextEncoder().encode(intro).length-4)+'\r\n\r\n';
      const batch=Array.from({length:16384},(_,n)=>'R'+String(n).padStart(5,'0')+intro+filler).join('');
      const file=new File([batch],'rows.md');
      if(file.size!==16*1024*1024)throw Error('Unexpected manuscript size');
      const frame=()=>new Promise(r=>requestAnimationFrame(r));
      const round=ms=>+ms.toFixed(1);
      const start=performance.now();
      await webOpen(file);
      const opened=performance.now();
      if(!state.large||!paper.querySelector('.flow-run')||flow.store.pieces.length!==1)
        throw Error('Opening should mount a single source page');
      await frame();await frame();
      const end=performance.now();
      if(!paper.querySelector('strong')||!paper.textContent.includes('R00000'))throw Error('Missing first row');
      return {open:round(opened-start),twoFrames:round(end-start)};
    });
    assert.deepEqual(errors,[]);
    builds[index].runs.push({...sample,load1m:+loadavg()[0].toFixed(2)});
  }finally{await browser.close()}
}
console.log(JSON.stringify({version,viewport,order,builds},null,2));
