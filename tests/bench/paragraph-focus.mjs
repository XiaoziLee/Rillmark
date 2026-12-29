// Probe how many sections are rebuilt on a single click, independent of file IO.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {cpus} from 'node:os';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
const paths=process.argv.slice(2);
if(!paths.length)paths.push('dist/index.html');
const viewport={width:1040,height:800};
const builds=await Promise.all(paths.map(async path=>({
  sha256:createHash('sha256').update(await readFile(path)).digest('hex'),runs:[]
})));
const browser=await chromium.launch();
async function measure(path){
  const page=await browser.newPage({viewport});
  page.setDefaultTimeout(20000);
  const samples=[];
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path).href);
  await page.waitForSelector('body[data-ready]');
  await page.evaluate(()=>{
    const frame=()=>new Promise(ok=>requestAnimationFrame(ok));
    window.__m={async time(start){await frame();await frame();return +((performance.now()-start).toFixed(1))}};
    for(const type of ['click','keydown','input']){
      document.addEventListener(type,()=>__m[type]=performance.now(),true);
    }
    document.addEventListener('focusin',e=>{if(e.target.matches('#paper textarea'))__m.focus=performance.now()},true);
  });
  for(const count of [32,400,1200,2400,2600]){
    const sample=await page.evaluate(async count=>{
      if(dirty)throw Error('unexpected dirty state');
      const body=Array.from({length:count},(_,n)=>'行号'+String(n).padStart(4,'0')+' **重点** 中文测试 🌐 markdown 0123456789\n\n').join('');
      const file=new File([body],count+'.md');
      const start=performance.now();
      await webOpen(file);
      const open=await __m.time(start);
      if(state.name!==file.name)throw Error('open failed');
      return {count,bytes:file.size,open,dense:state.dense,sections:paper.querySelectorAll('section').length,elements:paper.querySelectorAll('*').length,edits:[]};
    },count);
    for(let i=0;i<3;i++){
      await page.evaluate(()=>{__m.focus=0;__m.previous=[...paper.querySelectorAll('section')]});
      await page.locator('#paper p').first().click({position:{x:15,y:12}});
      const edit=await page.evaluate(async()=>{
        const ready=await __m.time(__m.click);
        if(!__m.focus || !active?.field || document.activeElement!==active.field)throw Error('editor focus missing');
        const removed=__m.previous.filter(node=>!node.isConnected).length;
        __m.previous=null;
        return {focus:+(__m.focus-__m.click).toFixed(1),ready,removed};
      });
      await page.keyboard.insertText('汉');
      edit.insert=await page.evaluate(async()=>{
        const ready=await __m.time(__m.input);
        if(!dirty||!state.text.includes('汉'))throw Error('insert failed');
        return ready;
      });
      await page.keyboard.press('Control+z');
      edit.undo=await page.evaluate(async()=>{
        const ready=await __m.time(__m.keydown);
        if(dirty||state.text.includes('汉'))throw Error('undo failed');
        return ready;
      });
      await page.keyboard.press('Escape');
      await page.evaluate(()=>__m.time(0));
      sample.edits.push(edit);
    }
    samples.push(sample);
  }
  assert.deepEqual(errors,[]);
  await page.close();
  return samples;
}
try{
  for(let i=0;i<2;i++){
    const order=Array.from(paths.keys());
    for(const index of i?order.reverse():order)builds[index].runs.push(await measure(paths[index]));
  }
  console.log(JSON.stringify({node:process.version,cpu:cpus()[0]?.model,platform:process.platform,
    arch:process.arch,chromium:browser.version(),viewport,builds},null,2));
}finally{await browser.close()}
