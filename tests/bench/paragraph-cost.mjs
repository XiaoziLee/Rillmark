// Time a 2400-paragraph file in fresh and warmed editors. Installation
// and WebAssembly startup precede the timer. The DOM and renderer wrappers
// only record timestamps; Chromium's own counters report actual layout.
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {cpus} from 'node:os';
const paths=process.argv.slice(2);
const renderer=paths[0]==='--renderer';
if(renderer)paths.shift();
if(!paths.length)paths.push('dist/index.html');
const browser=await chromium.launch();
const viewport={width:1040,height:800};
const builds=await Promise.all(paths.map(async path=>({
  sha256:createHash('sha256').update(await readFile(path)).digest('hex'),runs:[]
})));
// A second pass isolates the first large render from document mounting.
// instantiateStreaming includes streamed decompression and compilation.
// It overlaps HTML parsing and must not be added to file-open latency.
async function renderOnly(path){
  const page=await browser.newPage({viewport});
  await page.addInitScript(()=>{
    const original=WebAssembly.instantiateStreaming;
    WebAssembly.instantiateStreaming=function(...args){
      const start=performance.now(),work=original.apply(this,args);
      work.then(()=>{window.streamingMs=+(performance.now()-start).toFixed(2)},()=>{});
      return work;
    };
  });
  await page.goto(pathToFileURL(path).href);await page.waitForSelector('body[data-ready]');
  const result=await page.evaluate(()=>{
    const text=Array.from({length:2400},(_,i)=>'行号'+String(i).padStart(4,'0')+' **重点** 中文测试 🌐 markdown 0123456789\n\n').join('');
    const times=[];
    for(let i=0;i<9;i++){
      const start=performance.now(),blocks=call({op:'render',text,inline:state.inline,tags:equationTags});
      times.push(+(performance.now()-start).toFixed(2));
      if(blocks.length!==2400||!blocks.at(-1).html.includes('2399'))throw Error('排版结果异常');
    }
    return {streamingMs:window.streamingMs,times};
  });
  assert.ok(result.streamingMs>0);
  await page.close();
  return result;
}
async function measure(path){
  const page=await browser.newPage({viewport});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const client=await page.context().newCDPSession(page);
  await client.send('Performance.enable');
  async function counters(){
    return Object.fromEntries((await client.send('Performance.getMetrics')).metrics.map(({name,value})=>[name,value]));
  }
  const nav=performance.now();
  await page.goto(pathToFileURL(path).href);await page.waitForSelector('body[data-ready]');
  const startup=+(performance.now()-nav).toFixed(1);
  await page.evaluate(()=>{
    const original=renderDocument,replace=paper.replaceChildren,materialize=draw;
    let rec=null;
    const now=()=>performance.now();
    renderDocument=()=>{
      if(!rec)return original();
      rec.parseStart=now();const blocks=original();rec.parseEnd=now();return blocks;
    };
    paper.replaceChildren=function(...args){
      if(!rec)return replace.apply(this,args);
      rec.attachStart=now();const next=replace.apply(this,args);rec.attachEnd=now();return next;
    };
    draw=function(...args){
      if(!rec)return materialize(...args);
      rec.drawStart=now();const next=materialize(...args);rec.drawEnd=now();return next;
    };
    const content=Array.from({length:2400},(_,i)=>'行号'+String(i).padStart(4,'0')+' **重点** 中文测试 🌐 markdown 0123456789\n\n');
    const file=new File([content.join('')],'2400.md');
    const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    window.prepare=async count=>{
      if(count!==null)loadFile({name:'之前.md',text:content.slice(0,count).join('')});
      await frame();await frame();
    };
    window.openProbe=async()=>{
      rec={begin:now()};
      await webOpen(file);rec.open=now();
      await frame();rec.frame=now();await frame();rec.done=now();
      const data=rec;rec=null;
      if(state.name!==file.name||paper.querySelectorAll('.block').length!==2400||dirty)throw Error('文稿首开异常');
      // Each named delta ends at that mark, not at page navigation.
      // parseEnd covers the WASM renderer and its JSON bridge.
      // attachStart covers detached node construction and mount hooks.
      // drawEnd includes the synchronous scrollTop restoration.
      const entries=Object.entries(data);
      return Object.fromEntries([...entries.slice(1).map(([name,t],i)=>[name,+(t-entries[i][1]).toFixed(2)]),
        ['total',+(data.done-data.begin).toFixed(2)]]);
    };
    let key,input;
    window.events=[];
    document.addEventListener('keydown',()=>key=now(),true);
    document.addEventListener('input',()=>input=now(),true);
    document.addEventListener('input',()=>events.push([+(input-key).toFixed(2),+(now()-input).toFixed(2)]));
  });
  const trials=[];
  for(const previous of [null,0,1200,0,1200,0,1200,0,1200]){
    await page.evaluate(previous=>prepare(previous),previous);
    const before=await counters(),deltas=await page.evaluate(()=>openProbe()),after=await counters();
    const metric=name=>+((after[name]-before[name])*1000).toFixed(2);
    trials.push({previous,deltas,style:metric('RecalcStyleDuration'),layout:metric('LayoutDuration'),
      script:metric('ScriptDuration'),layouts:after.LayoutCount-before.LayoutCount});
  }
  // [keydown to input capture, input capture to document bubble].
  // Sum each event pair first, then compute percentiles.
  const letters='abcdefghijklmnopqrstuvwxyzabcdefghijklmn';
  await page.locator('#paper p').first().click({position:{x:15,y:12}});
  await page.evaluate(()=>{active.field.setSelectionRange(0,0);events.length=0});
  await page.keyboard.type(letters,{delay:12});
  const keys=await page.evaluate(prefix=>{
    if(!state.text.startsWith(prefix)||active?.field!==document.activeElement)throw Error('逐键输入异常');
    return events;
  },letters);
  assert.equal(keys.length,letters.length);
  assert.deepEqual(errors,[]);await page.close();
  return {startup,trials,keys};
}
try{
  const order=Array.from(paths.keys());
  order.push(...[...order].reverse());
  for(const i of order)builds[i].runs.push(await (renderer?renderOnly:measure)(paths[i]));
  console.log(JSON.stringify({viewport,cpu:cpus()[0]?.model,platform:process.platform,arch:process.arch,
    node:process.version,chromium:browser.version(),order,builds}));
}finally{await browser.close()}
