// Exercise the exact editor bytes shipped in each PE, using real host Rust
// file I/O and Chromium. Windows GUI and runtime tests are separate.
import {spawn,execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {restoredBytes} from './restore-check.mjs';

const editor=await readFile('dist/index.html');
const digest=data=>createHash('sha256').update(data).digest('hex');
console.log('Host',process.platform,process.arch,'editor',digest(editor));
function executable(zip){
  return execFileSync('python3',['-B','-c',
    'import sys,zipfile;sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read("Rillmark.exe"))',zip],
    {maxBuffer:64<<20});
}
const browser=await chromium.launch();
try{
  for(const [arch,machine] of [['arm64',0xaa64],['x64',0x8664]]){
    const base='dist/Rillmark-Windows-'+arch;
    const bytes=executable(base+'.zip');
    assert.equal(bytes.readUInt16LE(bytes.readUInt32LE(60)+4),machine);
    assert.ok((await readFile(base+'-Setup.exe')).includes(bytes),'outdated installer');
    const at=bytes.indexOf(editor);
    assert.ok(at>=0&&at===bytes.lastIndexOf(editor),'editor payload differs');
    const dir=await mkdtemp(join(tmpdir(),'rillmark-io-'));
    const file=join(dir,'editor.html');
    const host=spawn('native/target/debug/examples/document_io',[],{stdio:['pipe','pipe','inherit']});
    const done=once(host,'exit');
    const page=await browser.newPage({viewport:{width:1040,height:800}});
    const lines=createInterface({input:host.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(12000);
    let queue=Promise.resolve(),hold,release;
    function send(message){
      const result=queue.then(async()=>{
        host.stdin.write(JSON.stringify(message)+'\n');
        const row=await lines.next();
        assert.ok(!row.done,'Rust adapter exited early');
        const reply=JSON.parse(row.value);
        assert.equal(reply.failure,undefined);
        return reply;
      });
      queue=result.catch(err=>errors.push(err.message));
      return result;
    }
    const disk=async text=>assert.deepEqual(await send({op:'check',text}),{length:Buffer.byteLength(text),firstDifference:null});
    const opened=async msg=>page.evaluate(reply=>rillNative(reply),await send(msg));
    try{
      await writeFile(file,bytes.subarray(at,at+editor.length));
      await page.exposeFunction('nativeRequest',async message=>{
        const reply=await send(message);
        if(hold&&reply.status==='prepared'){
          hold();await release;
        }
        return reply;
      });
      await page.addInitScript(()=>{
        window.ipc={postMessage:raw=>{
          const m=JSON.parse(raw);
          if(['readWindow','readIndex','liveSavePages','finishLiveSave','abortLiveSave'].includes(m.op))
            nativeRequest(m).then(reply=>rillNative(reply)).catch(error=>{throw error});
        }};
      });
      await page.goto(pathToFileURL(file).href);
      await page.waitForSelector('body[data-ready]');
      const prefix='\ufeff'+'x'.repeat(4096),token='👩🏽‍💻';
      const tail='y'.repeat(75000)+'末尾\r\n混合\r换行\n\n'+'正文🌏\r\n\n'.repeat(270000)+'终\r\n';
      const initial=prefix+token+tail,removed=prefix+tail,extra='紧接着输入🌿';
      await opened({op:'init',text:initial});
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
      await key.press('Control+z');
      await page.waitForFunction(()=>!dirty&&pageEdits.size===0&&!!active?.field);
      await disk(initial);
      await key.press('Control+y');
      await page.waitForFunction(()=>dirty&&pageEdits.size===1&&!!active?.field);
      const prepared=new Promise(resolve=>hold=resolve);
      let resume;
      release=new Promise(resolve=>resume=resolve);
      await key.press('Control+s');
      let deadline;
      try{
        const timeout=new Promise((_,reject)=>{
          deadline=setTimeout(()=>reject(Error('no prepared save from native adapter')),12000);
        });
        await Promise.race([prepared,timeout]);
      }finally{clearTimeout(deadline)}
      await disk(initial);
      await key.insertText(extra);
      hold=null;resume();
      await page.waitForFunction(()=>documentId===2&&!pendingSave&&dirty);
      await disk(removed);
      await key.press('Control+s');
      await page.waitForFunction(()=>documentId===3&&!pendingSave&&!dirty);
      const expected=prefix+extra+tail;
      await disk(expected);
      // Replay two distinct modifications on opposite sides of a save.
      // Check all bytes twice: first in the editor against an independent
      // splice, then on disk against the prior generation until Ctrl+S.
      const replay=async(keyName,base,target)=>{
        await key.press(keyName);
        await page.waitForFunction(()=>!pageBusy&&!flow.reading&&active?.field===document.activeElement&&!!active?.field);
        const {modified,patches}=await page.evaluate(()=>({modified:dirty,patches:sortedPatches()}));
        assert.equal(modified,true);
        assert.ok(restoredBytes(base,patches).equals(Buffer.from(target)),'incorrect restored document after '+keyName);
        await disk(base);
      };
      for(const [keyName,base,target,version] of [
        ['Control+z',expected,initial,4],['Control+y',initial,expected,5]]){
        await replay(keyName,base,removed);
        await replay(keyName,base,target);
        await key.press('Control+s');
        await page.waitForFunction(n=>documentId===n&&!pendingSave&&!dirty,version);
        await disk(target);
      }
      await opened({op:'open'});
      await page.waitForFunction(s=>documentId===6&&!dirty&&state.text.includes(s),extra);
      await disk(expected);
      assert.deepEqual(errors,[]);
      console.log(arch,'scroll, Delete, undo, redo, late edit, cross-save undo and redo, four disk saves and reopen OK',Buffer.byteLength(expected),'bytes',digest(expected));
    }catch(e){
      console.error(arch,errors,await page.evaluate(()=>[state.large,state.raw,active?.start,active?.end,dirty,documentId,document.querySelector('#toast').textContent]));
      throw e;
    }finally{
      await page.close();
      host.stdin.end();assert.deepEqual(await done,[0,null]);
      await rm(dir,{recursive:true,force:true});
    }
  }
}finally{await browser.close()}
