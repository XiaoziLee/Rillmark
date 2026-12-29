// Compare existing offline builds, interleaving the order for each round.
// Measure browser automation as well as event handling. Do not patch editor code.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {cpus} from 'node:os';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const paths=process.argv.slice(2);
if(!paths.length)paths.push('dist/index.html');
const source=Array.from({length:220},(_,i)=>
  (i%10?'### ':'# ')+(i%10===3?'重复':String(i))+'\n\n'+'内容\n\n'.repeat(4)).join('');
const viewport={width:1040,height:800};
const builds=await Promise.all(paths.map(async path=>({
  sha256:createHash('sha256').update(await readFile(path)).digest('hex'),runs:[]
})));
const browser=await chromium.launch();
const round=x=>+x.toFixed(1);
try{
  for(let i=0;i<4;i++){
    const order=Array.from(paths.keys());
    for(const index of i%2?order.reverse():order){
      const page=await browser.newPage({viewport});
      await page.goto(pathToFileURL(paths[index]).href);
      await page.waitForSelector('body[data-ready]');
      const entry=page.locator('textarea');
      await entry.evaluate(field=>{
        window.inputCount=0;
        field.addEventListener('input',()=>window.inputCount++);
      });
      const start=performance.now();
      await entry.fill(source,{timeout:60000});
      const filled=performance.now();
      assert.equal(await page.evaluate(()=>state.text),source);
      const events=await page.evaluate(()=>window.inputCount);
      const escape=performance.now();
      await page.keyboard.press('Escape');
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      const end=performance.now();
      assert.equal(await page.locator('#paper .heading').count(),220);
      assert.equal(await page.evaluate(()=>state.text),source);
      builds[index].runs.push({events,fillMs:round(filled-start),escapeAndFramesMs:round(end-escape)});
      await page.close();
    }
  }
  for(const build of builds){
    const median=field=>{
      const values=build.runs.map(x=>x[field]).sort((a,b)=>a-b);
      return round((values[1]+values[2])/2);
    };
    build.median={fillMs:median('fillMs'),escapeAndFramesMs:median('escapeAndFramesMs')};
  }
  console.log(JSON.stringify({node:process.version,cpu:cpus()[0]?.model,platform:process.platform,
    arch:process.arch,chromium:browser.version(),viewport,utf8Bytes:Buffer.byteLength(source),
    utf16Units:source.length,headings:220,builds},null,2));
}finally{await browser.close()}
