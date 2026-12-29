// Integration with an actual competing writer. Only a freshly allocated,
// private TMPDIR is shared with native/examples/document_io. The adapter
// accepts no path and its saving code is not patched or instrumented.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,readdir,readFile,writeFile,rename,rm,lstat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {pathToFileURL} from 'node:url';
import {restoredBytes} from '../package/restore-check.mjs';
import {browserType} from '../browser.mjs';

const [html='dist/index.html',adapter='native/target/debug/examples/document_io']=process.argv.slice(2);
const browser=await browserType.launch();
const prefix='\ufeff'+'x'.repeat(4096),token='👩🏽‍💻',extra='新输入🌿';
const tail='y'.repeat(75000)+'末尾\r\n混合\r换行\n\n'+'正文🌏\r\n\n'.repeat(245000)+'原\r\n';
const initial=prefix+token+tail,removed=prefix+tail,expected=prefix+extra+tail;
const external=initial.replace(/原\r\n$/,'外\r\n');
assert.equal(Buffer.byteLength(initial),Buffer.byteLength(external));

async function exercise(mode){
  const root=await mkdtemp(join(tmpdir(),'rillmark-race-'));
  const host=spawn(resolve(adapter),[],{stdio:['pipe','pipe','inherit'],env:{...process.env,TMPDIR:root}});
  const done=once(host,'exit');
  const lines=createInterface({input:host.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
  const page=await browser.newPage({viewport:{width:1040,height:800}});
  page.setDefaultTimeout(18000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  let queue=Promise.resolve(),resume,failed=0;
  const wait=new Promise(resolve=>resume=resolve);
  function io(message){
    const job=queue.then(async()=>{
      host.stdin.write(JSON.stringify(message)+'\n');
      const line=await lines.next();
      assert.ok(!line.done,'adapter exited early');
      const reply=JSON.parse(line.value);
      if(reply.failure){
        assert.equal(message.op,'finishLiveSave',reply.failure);
        failed++;
        return {type:'liveSave',status:'failed',message:reply.failure,documentId:message.documentId,id:message.id};
      }
      return reply;
    });
    queue=job.catch(e=>errors.push(e.message));
    return job;
  }
  try {
    const loaded=await io({op:'init',text:initial});
    const list=await readdir(root);
    assert.equal(list.length,1,'adapter needs an isolated TMPDIR');
    const dir=join(root,list[0]),file=join(dir,'连续编辑.md');
    assert.ok((await lstat(dir)).isDirectory()&&(await lstat(file)).isFile());
    const disk=async text=>assert.ok((await readFile(file)).equals(Buffer.from(text)),mode+' unexpected disk contents');
    await disk(initial);
    await page.exposeFunction('diskRequest',async msg=>{
      const reply=await io(msg);
      if(reply.status==='prepared'){
        await page.evaluate(()=>{window.prepared=true});
        await wait;
      }
      return reply;
    });
    await page.addInitScript(()=>{
      window.ipc={postMessage:raw=>{
        const msg=JSON.parse(raw);
        if(['readWindow','readIndex','liveSavePages','finishLiveSave','abortLiveSave'].includes(msg.op))
          diskRequest(msg).then(reply=>rillNative(reply)).catch(e=>{throw e});
      }};
    });
    await page.goto(pathToFileURL(resolve(html)).href);
    await page.waitForSelector('body[data-ready]');
    await page.evaluate(data=>rillNative(data),loaded);
    const key=page.keyboard;
    await key.press('Control+Home');
    await page.waitForFunction(()=>!!active?.field);
    await key.press('Control+/');
    await page.waitForFunction(()=>state.raw&&active.field.value.length===4096);
    await page.evaluate(()=>active.field.setSelectionRange(4096,4096));
    await page.locator('#scroll').hover();
    for(let i=0;i<15;i++){
      await page.mouse.wheel(0,830);
      await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
    }
    await page.waitForFunction(()=>active?.field===document.activeElement&&
      active.field.getBoundingClientRect().bottom<scrollPane.getBoundingClientRect().top&&
      blocks[blocks.indexOf(active.block)+1]?.start>active.end);
    await key.press('Delete');
    await page.waitForFunction(()=>dirty&&pageEdits.size===1);
    await key.press('Control+z');await page.waitForFunction(()=>!dirty&&!pageEdits.size);
    await key.press('Control+y');await page.waitForFunction(()=>dirty&&pageEdits.size===1);
    await key.press('Control+s');await page.waitForFunction(()=>window.prepared);
    await disk(initial);
    await key.insertText(extra);
    const buffer=async text=>{
      const {id,changed,patches}=await page.evaluate(()=>({id:documentId,changed:dirty,patches:sortedPatches()}));
      assert.equal(id,1);assert.equal(changed,text!==initial);
      assert.ok(restoredBytes(initial,patches).equals(Buffer.from(text)),mode+' unexpected local buffer');
    };
    await buffer(expected);
    if(mode==='rename'){
      const newer=join(dir,'同步副本.md');
      await writeFile(newer,external,{flag:'wx'});
      await rename(newer,file);
    }else{
      assert.equal(mode,'in-place');
      await writeFile(file,external);
    }
    await disk(external);
    resume();
    await page.waitForFunction(()=>!pendingSave&&!pageBusy&&dirty&&!!document.querySelector('#save[data-write-failed]'));
    assert.equal(failed,1);
    await disk(external);await buffer(expected);
    for(const [cmd,text] of [['Control+z',removed],['Control+z',initial],['Control+y',removed],['Control+y',expected]]){
      await key.press(cmd);
      await page.waitForFunction(()=>!pageBusy&&!flow.reading);
      await buffer(text);await disk(external);
    }
    assert.deepEqual(errors,[]);
    console.log(mode,'refused commit after 15 wheels and two changes; full external file and both local undo/redo steps verified',Buffer.byteLength(external));
  }finally{
    resume();await page.close();await queue;
    host.stdin.end();
    const result=await done;
    await rm(root,{recursive:true,force:true});
    assert.deepEqual(result,[0,null]);
  }
}
try{
  for(const mode of ['rename','in-place'])await exercise(mode);
}finally{await browser.close()}
