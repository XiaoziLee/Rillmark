// Run explicitly from the repository root. Uses one headless browser,
// three generated disk files and the existing, unmodified single-file UI.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtemp, open, readFile, rmdir, unlink, writeFile} from 'node:fs/promises';
import {cpus, tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const html=resolve(process.argv.includes('--preview')?'target/preview/index.html':'dist/index.html');
const report={
  head:execFileSync('git',['rev-parse','--short','HEAD'],{encoding:'utf8'}).trim(),
  sha256:createHash('sha256').update(await readFile(html)).digest('hex'),
  node:process.version,system:process.platform+' '+process.arch,cpu:cpus()[0]?.model,
  viewport:{width:1040,height:800},pageBytes:65536
};
const size=report.pageBytes,folder=await mkdtemp(join(tmpdir(),'rillmark-flow-'));
const round=x=>+x.toFixed(1);
const summarize=values=>{
  const sorted=values.slice().sort((a,b)=>a-b);
  const quantile=q=>round(sorted[Math.ceil(sorted.length*q)-1]);
  return {n:sorted.length,p50:quantile(.5),p95:quantile(.95),max:quantile(1)};
};
const label=n=>'R'+String(n).padStart(5,'0');
async function fixtures(){
  const rows=await open(join(folder,'rows.md'),'wx');
  try{
    const intro=' **加粗** 中文 🌏 ';
    const filler='a'.repeat(1024-6-Buffer.byteLength(intro)-4)+'\r\n\r\n';
    for(let page=0;page<256;page++){
      const batch=Array.from({length:64},(_,n)=>label(page*64+n)+intro+filler).join('');
      assert.equal(Buffer.byteLength(batch),size);
      await rows.writeFile(batch);
    }
  }finally{await rows.close()}
  const long=Buffer.alloc(64*size,120);
  long.write('👨‍👩‍👧‍👦',4094);long.write('e\u0301',size-1);
  long.write('MIDPOINT',size*32);long.write('ENDPOINT',long.length-8);
  await writeFile(join(folder,'line.md'),long);
  const mixed=Buffer.alloc(64*size,120);
  function at(page,offset,text){
    const start=size*page-offset;
    mixed.write('\n\n'+text+'\n\n',start-2);
  }
  // Inside a document the parsed block includes one terminating LF.
  const math=n=>'$$\n\\frac{a}{b}'.padEnd(n-4)+'\n$$';
  const rowsOf=n=>'| A | B | C | D |\n| --- | --- | --- | --- |\n'+
    ('| item | value | test | row |\n').repeat(n-1).trimEnd();
  at(3,100,math(16384));
  at(6,100,math(16385));
  at(10,4203,'| '+'h'.repeat(4200)+'🌏 | 值 |\r\n| --- | --- |\n| '+'v'.repeat(5100)+' | 初稿 |');
  at(14,123,rowsOf(256));
  at(18,123,rowsOf(257));
  at(22,123,'~~~rust\nlet x = "'+'x'.repeat(6000)+'";\n~~~');
  await writeFile(join(folder,'blocks.md'),mixed);
}

let browser;
try{
  await fixtures();
  browser=await chromium.launch();
  report.chromium=browser.version();
  const p=await browser.newPage({viewport:report.viewport});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(12000);
  await p.goto(pathToFileURL(html).href);
  await p.waitForSelector('body[data-ready]');
  const client=await p.context().newCDPSession(p);
  await p.evaluate(()=>{
    const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    const b=window.__bench={
      reads:0,bytes:0,marks:{},peak:null,
      reset(){this.reads=this.bytes=0;this.peak={frames:0,runs:0,blocks:0,elements:0,pages:0,textUnits:0}},
      async until(check){
        const start=performance.now();
        while(!check()){
          if(performance.now()-start>10000)throw Error('deadline '+check);
          await frame();
        }
      },
      async painted(start){await frame();await frame();return performance.now()-start},
      visible(){
        const view=scrollPane.getBoundingClientRect(),found=[];
        for(const node of paper.querySelectorAll('p')){
          const rect=node.getBoundingClientRect();
          if(rect.bottom>view.top&&rect.top<view.bottom&&node.textContent.startsWith('R'))
            found.push(Number(node.textContent.slice(1,6)));
        }
        return found;
      }
    };
    const originalOpen=webOpen;
    webOpen=file=>{
      b.reset();b.name=file.name;b.start=performance.now();
      return originalOpen(file);
    };
    const slice=File.prototype.slice;
    File.prototype.slice=function(...args){
      const part=slice.apply(this,args);
      b.reads++;b.bytes+=part.size;
      return part;
    };
    for(const name of ['compositionend','keydown','wheel']){
      document.addEventListener(name,()=>{b.marks[name]=performance.now()},{capture:true,passive:true});
    }
    requestAnimationFrame(function sample(){
      const m=b.peak;
      if(m&&state.large&&state.name===b.name){
        m.frames++;
        m.runs=Math.max(m.runs,paper.getElementsByClassName('flow-run').length);
        m.blocks=Math.max(m.blocks,paper.getElementsByClassName('block').length);
        m.elements=Math.max(m.elements,paper.getElementsByTagName('*').length);
        m.pages=Math.max(m.pages,flow.store?.pieces.length||0);
        m.textUnits=Math.max(m.textUnits,state.text.length);
      }
      requestAnimationFrame(sample);
    });
  });
  const openFile=async name=>{
    const choice=p.waitForEvent('filechooser');
    await p.locator('#open').click();
    const picker=await choice;
    await picker.setFiles(join(folder,name));
    const result=await p.evaluate(async name=>{
      const b=__bench;
      await b.until(()=>state.name===name&&state.large&&paper.querySelector('.flow-run'));
      if(!b.start)throw Error('file-open timer was not started');
      return {ms:await b.painted(b.start),reads:b.reads,requestedBytes:b.bytes};
    },name);
    result.ms=round(result.ms);
    return result;
  };
  const peak=()=>p.evaluate(()=>__bench.peak);
  const seek=async(page,offset=0)=>{
    const result=await p.evaluate(async({page,offset})=>{
      const b=__bench,start=performance.now(),reads=b.reads;
      if(!await flow.jump({page,offset},undefined,false))throw Error('jump failed');
      const initial=await b.painted(start),pending=paper.hasAttribute('data-context-pending');
      if(state.name==='rows.md'){
        const marker='R'+String(page*64).padStart(5,'0');
        const view=scrollPane.getBoundingClientRect();
        const present=[...paper.querySelectorAll('p,.context-pending')].some(node=>{
          if(!node.textContent.includes(marker))return false;
          const rect=node.getBoundingClientRect();
          return rect.bottom>view.top&&rect.top<view.bottom;
        });
        if(!present)throw Error('target not in initial viewport '+marker);
      }
      if(pending)await b.until(()=>!paper.hasAttribute('data-context-pending'));
      const rendered=pending?await b.painted(start):initial;
      return {page,initial,rendered,pending,reads:b.reads-reads,visible:b.visible()};
    },{page,offset});
    result.initial=round(result.initial);result.rendered=round(result.rendered);
    return result;
  };

  console.error('Measuring 16 MiB rows');
  const rows=report.rows={open:await openFile('rows.md')};
  const wheel=[];
  await p.locator('#scroll').hover();
  let visible=await p.evaluate(()=>__bench.visible());
  assert.equal(visible[0],0);
  for(const delta of [470,-470]){
    let count=0;
    while(delta>0?visible[0]<66:visible[0]>60){
      assert.ok(++count<=130,'wheel stalled');
      await p.evaluate(()=>{__bench.marks.wheel=0;__bench.top=scrollPane.scrollTop});
      await p.mouse.wheel(0,delta);
      const sample=await p.evaluate(async()=>{
        const b=__bench;
        await b.until(()=>b.marks.wheel&&scrollPane.scrollTop!==b.top);
        return {ms:await b.painted(b.marks.wheel),seen:b.visible()};
      });
      const next=sample.seen;
      assert.ok(next.length,'blank viewport');
      assert.ok(next.every((n,i)=>n===next[0]+i),'skipped row inside viewport');
      assert.ok(delta>0?next[0]>=visible[0]&&next[0]<=visible.at(-1)+1:
        next[0]<=visible[0]&&next.at(-1)>=visible[0]-1,'non-contiguous wheel');
      wheel.push(sample.ms);visible=next;
    }
    rows[delta>0?'forward':'backward']={events:count,visible};
  }
  rows.wheelMs=summarize(wheel);
  const commits=[],undo=[];
  for(let i=0;i<8;i++){
    const row=63+i%2;
    await p.locator('#paper p').filter({hasText:label(row)}).click({position:{x:55,y:12}});
    await client.send('Input.imeSetComposition',{text:'zhongwen',selectionStart:8,selectionEnd:8});
    assert.ok(await p.evaluate(()=>composing&&!dirty&&!pageEdits.size&&!state.text.includes('zhongwen')));
    await client.send('Input.insertText',{text:'中文测量'});
    commits.push(await p.evaluate(async row=>{
      const b=__bench;
      await b.until(()=>!composing&&dirty&&pageEdits.get(Math.floor(row/64))?.text.includes('中文测量'));
      return b.painted(b.marks.compositionend);
    },row));
    await p.keyboard.press('Control+z');
    undo.push(await p.evaluate(async()=>{
      const b=__bench;
      await b.until(()=>!dirty&&!pageEdits.size&&!state.text.includes('中文测量'));
      return b.painted(b.marks.keydown);
    }));
    await p.keyboard.press('Escape');
  }
  rows.imeMs=summarize(commits);rows.undoMs=summarize(undo);
  rows.seeks=[];
  for(const page of [203,7,117,60,241,139,36,183,203,7,117,60]){
    const result=await seek(page);
    assert.ok(result.visible.includes(page*64),'target row not visible '+JSON.stringify(result));
    rows.seeks.push(result);
  }
  rows.firstTextMs=summarize(rows.seeks.map(r=>r.initial));
  rows.finalRenderMs=summarize(rows.seeks.map(r=>r.rendered));
  const endpoints={Home:[],End:[]};
  for(let i=0;i<6;i++)for(const key of ['Home','End']){
    await p.keyboard.press('Control+'+key);
    endpoints[key].push(await p.evaluate(async target=>{
      const b=__bench;
      await b.until(()=>active?.field===document.activeElement&&flow.cursor().page===target);
      return b.painted(b.marks.keydown);
    },key==='Home'?0:255));
  }
  rows.homeMs=summarize(endpoints.Home);rows.endMs=summarize(endpoints.End);
  rows.samplesMs=Object.fromEntries(Object.entries({
    wheel,commit:commits,undo,home:endpoints.Home,end:endpoints.End
  }).map(([key,values])=>[key,values.map(round)]));
  rows.peak=await peak();
  assert.ok(rows.peak.pages<=3&&rows.peak.runs<20&&rows.peak.elements<2000);

  console.error('Measuring a single 4 MiB line');
  const line=report.line={open:await openFile('line.md')};
  line.middle=await seek(32);
  assert.ok(await p.evaluate(()=>paper.textContent.includes('MIDPOINT')));
  await p.keyboard.press('Control+End');
  line.end=await p.evaluate(async()=>{
    const b=__bench;
    await b.until(()=>active?.field?.value.endsWith('ENDPOINT'));
    return {ms:await b.painted(b.marks.keydown),fieldUnits:active.field.value.length};
  });
  line.end.ms=round(line.end.ms);line.peak=await peak();
  assert.ok(line.end.fieldUnits<=4096&&line.peak.pages<=3&&line.peak.runs<16);

  console.error('Checking bounded display equations, tables and code');
  const blocks=report.blocks={open:await openFile('blocks.md')};
  await seek(3);
  assert.equal(await p.locator('#paper mfrac').count(),1);
  await seek(6);
  assert.equal(await p.locator('#paper math').count(),0);
  assert.ok(await p.locator('#paper pre code.language-tex').count());
  await seek(10);
  const th=p.locator('#paper th').first();
  assert.ok((await th.textContent()).endsWith('🌏'));
  assert.equal((await p.locator('#paper td').first().textContent()).length,5100);
  await th.click();
  assert.equal(await p.locator('.grid-editor input').count(),4);
  await p.locator('.grid-editor td input').nth(1).fill('复核');
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#paper td').nth(1).textContent(),'复核');
  await p.keyboard.press('Control+z');await p.keyboard.press('Escape');
  assert.ok(await p.evaluate(()=>!dirty&&pageEdits.size===0));
  await seek(14);
  await p.locator('#paper th').first().click();
  blocks.gridInputs=await p.locator('.grid-editor input').count();
  assert.equal(blocks.gridInputs,1024);
  await p.evaluate(()=>__bench.painted(0));
  await p.keyboard.press('Escape');
  await seek(18);
  assert.ok(await p.locator('#paper .table-fragment').count());
  await seek(22);
  assert.equal(await p.locator('#paper .fence-tools').count(),1);
  blocks.peak=await peak();
  assert.ok(blocks.peak.pages<=3);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify(report,null,2));
}finally{
  await browser?.close();
  for(const name of ['rows.md','line.md','blocks.md']){
    try{await unlink(join(folder,name))}catch(error){if(error.code!=='ENOENT')throw error}
  }
  await rmdir(folder);
}
