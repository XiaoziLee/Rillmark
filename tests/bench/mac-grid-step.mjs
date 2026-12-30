// Compare two local editor builds. Include synchronous WebKit layout for
// each key, excluding screen refresh and the automation round trip.
import {browserType} from '../browser.mjs';
import {pathToFileURL} from 'node:url';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const paths=process.argv.slice(2);
if(!paths.length)paths.push('dist/index.html');
const median=xs=>xs.slice().sort((a,b)=>a-b)[Math.floor(xs.length/2)];
const browser=await browserType.launch();
const steps=16;
async function run(path,large){
  const page=await browser.newPage({viewport:{width:844,height:620}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await page.goto(pathToFileURL(path).href);await page.waitForSelector('body[data-ready]');
  await page.evaluate(async large=>{
    const table='| Index | Reading | Value |\n| --- | --- | --- |\n'+
      Array.from({length:760},(_,i)=>'| '+i+' | **Moon** | 月🌙\\|光 |').join('\n');
    if(large)await webOpen(new File([table,'\n\n','Memo.\n\n'.repeat(320000)],'Rows.md'));
    else loadFile({name:'Rows.md',text:table+'\n\n'+'Memo.\n\n'.repeat(4100)});
    await document.fonts.ready;
  },large);
  await page.waitForFunction(()=>!flow.reading&&blocks.some(b=>b.gridPart));
  const data=await page.evaluate(steps=>{
    const pos=state.text.indexOf('| 2 |');
    draw(pos+2,pos+2,{fragmentRow:pos,col:2});
    const original=active.node.querySelector('table'),source=state.text;
    const times=[];
    let row=2;
    original.getBoundingClientRect();
    for(const direction of [1,-1])for(let i=0;i<steps;i++){
      const key=direction>0?'ArrowDown':'ArrowUp',next=row+direction;
      const e=new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,repeat:i>0});
      const start=performance.now();
      document.activeElement.dispatchEvent(e);
      const input=document.activeElement;
      const rect=input.getBoundingClientRect();
      times.push(performance.now()-start);
      if(!e.defaultPrevented||input.value!=='月🌙|光'||input.closest('tr').cells[0].textContent!==String(next)||
         input.selectionStart!==(direction>0?0:5)||rect.height===0||dirty||state.text!==source)
        throw Error('Unexpected cell at row '+next);
      row=next;
    }
    return {large:!!state.large,retained:original.isConnected,times};
  },steps);
  assert.equal(data.large,large);
  assert.deepEqual(errors,[]);await page.close();
  return {...data,medianMs:median(data.times)};
}
try{
  const builds=await Promise.all(paths.map(async path=>({
    sha256:createHash('sha256').update(await readFile(path)).digest('hex'),runs:[]
  })));
  for(let round=0;round<3;round++){
    const order=Array.from(paths.keys());
    for(const j of round%2?order.reverse():order)
      for(const large of [false,true])builds[j].runs.push(await run(paths[j],large));
  }
  for(const build of builds)
    build.medianMs=[false,true].map(large=>median(build.runs.filter(r=>r.large===large).map(r=>r.medianMs)));
  console.log(JSON.stringify({engine:browserType.name(),version:browser.version(),keys:2*steps,builds},null,2));
}finally{await browser.close()}
