// Run manually. Each target is the first query in a fresh document, with no
// renderer cache from another search. Files are newly written, not cold disk.
// node tests/bench/first-find.mjs --mib=100 --shape=rows --rounds=5
// For --mode=rust or --mode=bridge build the first_find release example.
// The optional --host and --html arguments choose a private binary and UI.
import assert from 'node:assert/strict';
import {parseArgs} from 'node:util';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {createHash} from 'node:crypto';
import {mkdtemp,open,readFile,rmdir,unlink} from 'node:fs/promises';
import {tmpdir,cpus,loadavg} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const {values:args}=parseArgs({options:{
  mode:{type:'string',default:'web'},mib:{type:'string',default:'3'},
  shape:{type:'string',default:'rows'},rounds:{type:'string',default:'1'},
  html:{type:'string',default:'target/preview/index.html'},
  host:{type:'string',default:'native/target/release/examples/first_find'+(process.platform==='win32'?'.exe':'')}
}});
const {mode,shape}=args,mib=Number(args.mib),rounds=Number(args.rounds);
assert.ok(['web','bridge','rust'].includes(mode)&&['rows','line'].includes(shape));
assert.ok(Number.isInteger(mib)&&mib>=3&&mib<=1024);
assert.ok(Number.isInteger(rounds)&&rounds>=1&&rounds<=25);
const html=resolve(args.html),host=resolve(args.host),viewport={width:1040,height:800};
const targets={head:'开头目标🌱',tail:'末尾目标🌳'};
const hash=async path=>createHash('sha256').update(await readFile(path)).digest('hex');
const report={mode,shape,mib,rounds,viewport,cpu:cpus()[0]?.model,system:process.platform+' '+process.arch,
  node:process.version,html:mode==='rust'?null:await hash(html),host:mode==='web'?null:await hash(host),
  samples:[]};

const end=shape==='rows'?'\r\n\r\n':'';
const lead='N'.repeat(32)+(shape==='rows'?'中文 **段落** 🪐 ':'中文长行 🪐 ');
const body=lead+'x'.repeat(1024-Buffer.byteLength(lead+end))+end;
// The final marker overwrites ASCII bytes. Check exact normalized UTF-16
// offsets independently of both the Rust search and the DOM selection.
const offsets={head:0,tail:body.replaceAll('\r\n','\n').length*64-
  Buffer.byteLength(targets.tail)-end.replaceAll('\r\n','\n').length};

async function fixture(path){
  const block=Buffer.from(body.repeat(1024));
  assert.equal(block.length,1048576);
  const file=await open(path,'wx');
  try{
    for(let i=0;i<mib;i++){
      const bytes=i===0||i===mib-1?Buffer.from(block):block;
      if(!i)bytes.write(targets.head,0);
      if(i===mib-1)bytes.write(targets.tail,bytes.length-end.length-Buffer.byteLength(targets.tail));
      await file.writeFile(bytes);
    }
    await file.sync();
    assert.equal((await file.stat()).size,mib*1048576);
  }finally{await file.close()}
}

function adapter(path){
  const child=spawn(host,[path],{stdio:['pipe','pipe','inherit']});
  const done=once(child,'exit');
  const lines=createInterface({input:child.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
  let queue=Promise.resolve();
  return {
    send(message){
      return queue=queue.then(async()=>{
        child.stdin.write(JSON.stringify(message)+'\n');
        const next=await lines.next();
        assert.ok(!next.done,'Rust adapter exited before replying');
        return JSON.parse(next.value);
      });
    },
    async close(){
      try{await queue}finally{child.stdin.end();assert.equal((await done)[0],0)}
    }
  };
}

async function rust(peer,target,page){
  const first=await peer.send({op:'open'});
  const reply=await peer.send({op:'findPages',request:{
    query:targets[target],id:1,reverse:false,page:0,start:0,patches:[]
  }});
  assert.equal(first.size,mib*1048576);
  assert.equal(reply.hit.page,page);
  assert.equal(reply.hit.start,offsets[target]);
  assert.equal(reply.hit.end-reply.hit.start,targets[target].length);
  const sample={openFirstPageMs:first.rustMs,scanMs:reply.rustMs};
  if(target==='tail'){
    const control=await peer.send({op:'readThrough'});
    assert.equal(control.bytes,first.size);
    assert.equal(control.batches,mib);
    sample.readAndDecodeMs=control.rustMs;
  }
  return sample;
}

async function renderer(browser,path,peer,target,page){
  const p=await browser.newPage({viewport});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(90000);
  try{
    if(peer){
      await p.exposeFunction('nativeRequest',m=>peer.send(m));
      // The real Rust code is connected to a browser over this test bridge.
      // Its serialization, scheduling and Chromium differ from Wry/WKWebView.
      await p.addInitScript(()=>{
        window.ipc={postMessage:raw=>{
          const message=JSON.parse(raw);
          if(!['readWindow','readIndex','findPages'].includes(message.op))return;
          nativeRequest(message).then(reply=>{
            if(reply.type==='findResult'){
              window.trace.result=performance.now();
              window.trace.rustMs=reply.rustMs;
            }
            rillNative(reply);
          });
        }};
      });
    }
    await p.goto(pathToFileURL(html).href);
    await p.waitForSelector('body[data-ready]');
    await p.evaluate(async bridged=>{
      const trace=window.trace={reads:0,bytes:0};
      if(bridged){
        trace.start=performance.now();
        const opened=await nativeRequest({op:'open'});
        trace.firstPageRustMs=opened.rustMs;
        rillNative(opened);
        trace.mounted=performance.now();
      }else{
        const load=webOpen,scan=webScan,slice=File.prototype.slice;
        webOpen=async file=>{
          trace.start=performance.now();
          await load(file);
          trace.mounted=performance.now();
        };
        File.prototype.slice=function(...args){
          const part=slice.apply(this,args);
          if(trace.scanning){trace.reads++;trace.bytes+=part.size}
          return part;
        };
        webScan=async(...args)=>{
          trace.scanning=true;
          try{return await scan(...args)}
          finally{trace.result=performance.now();trace.scanning=false}
        };
      }
    },!!peer);
    if(!peer){
      const choose=p.waitForEvent('filechooser');
      await p.locator('#open').click();
      await (await choose).setFiles(path);
    }
    await p.locator('#paper.continuous .flow-run').first().waitFor({state:'attached'});
    await p.keyboard.press('Control+f');
    const input=p.locator('#page-search input[type=search]');
    await input.fill(targets[target]);
    await p.evaluate(()=>{
      document.addEventListener('keydown',e=>{
        if(e.key==='Enter')trace.enter=performance.now();
      },true);
      const output=document.querySelector('#page-search output');
      const observer=new MutationObserver(()=>{
        if(!output.textContent.includes('找到匹配内容'))return;
        observer.disconnect();
        trace.selected=performance.now();
        requestAnimationFrame(()=>requestAnimationFrame(()=>trace.framed=performance.now()));
      });
      observer.observe(output,{childList:true});
    });
    await input.press('Enter');
    await p.waitForFunction(()=>trace.framed);
    const result=await p.evaluate(({page,query,offset})=>{
      const field=active?.field,pane=scrollPane.getBoundingClientRect();
      if(!field||field!==document.activeElement||flow.cursor().page!==page||
          flow.cursor().offset!==offset||
          field.value.slice(field.selectionStart,field.selectionEnd)!==query||dirty)
        throw Error('Wrong selection or unintended edit');
      const y=caretY(field);
      return {...trace,caretInPane:y>=pane.top&&y<=pane.bottom};
    },{page,query:targets[target],offset:offsets[target]});
    const {start,mounted,enter,result:found,selected,framed,caretInPane}=result;
    assert.ok(start<=mounted&&mounted<=enter&&enter<=found&&found<=selected&&selected<=framed);
    assert.ok(caretInPane,'Selected end is outside the editor viewport');
    assert.deepEqual(errors,[]);
    return {mountMs:mounted-start,automationMs:enter-mounted,enterToHitMs:found-enter,
      enterToSelectionMs:selected-enter,enterToFramesMs:framed-enter,openToFramesMs:framed-start,
      ...(peer?{firstPageRustMs:result.firstPageRustMs,scanRustMs:result.rustMs}:
        {slicesDuringScan:result.reads,slicedBytes:result.bytes})};
  }finally{await p.close()}
}

const dir=await mkdtemp(join(tmpdir(),'rillmark-find-')),path=join(dir,'search.md');
let browser;
try{
  await fixture(path);
  if(mode!=='rust'){
    browser=await chromium.launch();
    report.chromium=browser.version();
  }
  for(let i=0;i<rounds;i++){
    for(const target of i%2?['tail','head']:['head','tail']){
      const page=target==='head'?0:mib*16-1;
      const peer=mode==='web'?null:adapter(path);
      try{
        const load=loadavg()[0];
        const result=browser?await renderer(browser,path,peer,target,page):await rust(peer,target,page);
        report.samples.push({round:i+1,target,load,...result});
      }finally{if(peer)await peer.close()}
    }
  }
  console.log(JSON.stringify(report,null,2));
}finally{
  if(browser)await browser.close();
  await unlink(path);
  await rmdir(dir);
}
