// Alternate two local builds. Measure key handling through the forced
// layout, independently of screen refresh, IPC and application launch.
import {browserType} from '../browser.mjs';
import {pathToFileURL} from 'node:url';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const paths=process.argv.slice(2);
if(!paths.length)paths.push('dist/index.html');
const letters='abcdef0123456789'.repeat(2),prefix='> Notes ';
const samples=['f_i\'(y)','\\frac{x_\\alpha}{y^\\beta}','\\sum_{i,j=1}^n','\\lim_{n\\to\\infty} a_n'];
const term=n=>' $'+samples[n%samples.length]+'$ ';
const browser=await browserType.launch();
const median=values=>values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)];
async function run(path,large){
  const page=await browser.newPage({viewport:{width:920,height:810}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await page.goto(pathToFileURL(path).href);await page.waitForSelector('body[data-ready]');
  const line=prefix+Array.from({length:16},(_,i)=>term(i)).join('and')+' end';
  await page.evaluate(async({line,at,large})=>{
    const text=line+'\n\nTomorrow.';
    if(large)await webOpen(new File([text,'\n\n','Long memo\n\n'.repeat(210000)],'Curves.md'));
    else loadFile({name:'Curves.md',text});
    draw(at);await document.fonts.ready;
    const field=active.field,math=[...paper.querySelectorAll('.inline-sheet math')];
    window.record={field,math,times:[]};
    let start;
    document.addEventListener('input',e=>{if(e.target===field)start=performance.now()},true);
    document.addEventListener('input',e=>{
      if(e.target!==field)return;
      active.node.getBoundingClientRect();
      record.times.push(performance.now()-start);
    });
  },{line,at:prefix.length,large});
  await page.keyboard.type(letters);
  const result=await page.evaluate(()=>({
    field:active.field===record.field,text:active.field.value,large:!!state.large,
    retained:record.math.filter(m=>m.isConnected).length,times:record.times
  }));
  assert.equal(result.large,large);assert.equal(result.field,true);
  assert.equal(result.text,prefix+letters+line.slice(prefix.length));
  assert.equal(result.retained,16);
  assert.equal(result.times.length,letters.length);
  assert.deepEqual(errors,[]);await page.close();
  return {large,times:result.times,medianMs:median(result.times)};
}
try{
  const builds=await Promise.all(paths.map(async path=>({
    sha256:createHash('sha256').update(await readFile(path)).digest('hex'),runs:[]
  })));
  for(let i=0;i<3;i++){
    const order=Array.from(paths.keys());
    for(const j of i%2?order.reverse():order){
      for(const large of [false,true])builds[j].runs.push(await run(paths[j],large));
    }
  }
  for(const b of builds)b.medianMs=[false,true].map(large=>median(b.runs.filter(x=>x.large===large).map(x=>x.medianMs)));
  console.log(JSON.stringify({engine:browserType.name(),version:browser.version(),terms:16,keys:letters.length,builds},null,2));
}finally{await browser.close()}
