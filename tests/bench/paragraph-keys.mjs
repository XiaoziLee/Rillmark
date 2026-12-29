// Measure synchronous browser input on the same five documents as paragraph-focus.
// Each run uses native key events and leaves build artifacts untouched.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {cpus} from 'node:os';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const paths=process.argv.slice(2);
if(!paths.length)paths.push('dist/index.html');
const viewport={width:1040,height:800},letters='abcdefghijklmnopqrstuvwxyzabcdefghijklmn';
const builds=await Promise.all(paths.map(async path=>({
  sha256:createHash('sha256').update(await readFile(path)).digest('hex'),runs:[]
})));
const browser=await chromium.launch();
async function measure(path){
  const page=await browser.newPage({viewport});
  page.setDefaultTimeout(20000);
  const errors=[],samples=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path).href);
  await page.waitForSelector('body[data-ready]');
  await page.evaluate(()=>{
    let down,start;
    document.addEventListener('keydown',()=>down=performance.now(),true);
    document.addEventListener('input',()=>start=performance.now(),true);
    document.addEventListener('input',e=>{
      if(e.target!==active?.field)return;
      const end=performance.now();
      __keys.push({key:+(end-down).toFixed(2),input:+(end-start).toFixed(2)});
    });
  });
  for(const count of [32,400,1200,2400,2600]){
    const context=await page.evaluate(async count=>{
      const body=Array.from({length:count},(_,n)=>'行号'+String(n).padStart(4,'0')+' **重点** 中文测试 🌐 markdown 0123456789\n\n').join('');
      const file=new File([body],count+'.md');
      loadFile({name:file.name,text:body});
      return {count,bytes:file.size,dense:state.dense,sections:paper.querySelectorAll('section').length};
    },count);
    await page.locator('#paper p').first().click({position:{x:15,y:12}});
    await page.evaluate(async letters=>{
      const field=active.field;
      field.setSelectionRange(0,0);
      window.__expected=letters+state.text;
      window.__keys=[];
      await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)));
    },letters);
    await page.keyboard.type(letters,{delay:12});
    const times=await page.evaluate(()=>{
      if(state.text!==__expected||active?.field!==document.activeElement)throw Error('input or focus lost');
      return __keys;
    });
    assert.equal(times.length,letters.length);
    samples.push({...context,times});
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
