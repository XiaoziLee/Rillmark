// Compare two unmodified pages using only temporary, in-memory manuscripts.
// The first page can be a known-bad release. Only the second must pass.
import {chromium} from 'playwright';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const files=process.argv.slice(2).map(file=>resolve(file));
assert.equal(files.length,2,'node tests/bench/detached.mjs previous.html current.html');
const viewport={width:1040,height:800};
const browser=await chromium.launch();
const report={browser:browser.version(),viewport,bytes:3*1024*1024,builds:[]};
try{
  for(const file of files){
    const build={sha256:createHash('sha256').update(await readFile(file)).digest('hex'),actions:[]};
    report.builds.push(build);
    const p=await browser.newPage({viewport});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.goto(pathToFileURL(file).href);
    await p.waitForSelector('body[data-ready]');
    for(const key of ['Delete','Backspace','ArrowRight','ArrowLeft']){
      const left=key==='Backspace'||key==='ArrowLeft',at=left?24576:4096;
      const before=await p.evaluate(async({at,left,bytes})=>{
        await webOpen(new File(['x'.repeat(bytes)],'离屏.md'));
        if(!state.raw)toggleSource();
        draw(at,at,{left:!left});
        const frame=()=>new Promise(r=>requestAnimationFrame(r));
        await frame();await frame();
        scrollPane.scrollTop=left?0:12000;
        for(let n=0;n<90;n++){
          await frame();
          const i=blocks.indexOf(active?.block);
          if(i<0||document.activeElement!==active.field)break;
          const neighbor=left?blocks[i-1]?.end:blocks[i+1]?.start;
          if((left?at-neighbor:neighbor-at)>4096){
            const box=active.field.getBoundingClientRect(),view=scrollPane.getBoundingClientRect();
            return {at:active.start+active.field.selectionStart,neighbor,
              outside:box.bottom<=view.top||box.top>=view.bottom,scrollTop:scrollPane.scrollTop};
          }
        }
        throw Error('Did not detach the neighbouring run');
      },{at,left,bytes:report.bytes});
      assert.equal(before.at,at);
      assert.ok(before.outside);
      await p.keyboard.press(key);
      const del=key==='Delete'||key==='Backspace';
      const after=await p.evaluate(()=>({
        removed:[...pageEdits.values()].reduce((n,p)=>n+p.original.length-p.text.length,0),
        caret:active?.start+active?.field?.selectionStart,
        start:active?.start,end:active?.end,dirty
      }));
      const record={key,before,after};
      build.actions.push(record);
      if(after.dirty){
        await p.keyboard.press('Control+z');
        await p.waitForFunction(()=>!dirty&&!!active?.field);
        record.undo=await p.evaluate(()=>({
          caret:active.start+active.field.selectionStart,
          exact:!pageEdits.size&&flow.store.pieces[0].raw==='x'.repeat(65536)
        }));
      }
      if(build===report.builds[1]){
        assert.equal(after.removed,Number(del));
        assert.equal(after.dirty,del);
        assert.equal(after.caret,at-Number(del&&left));
        if(del)assert.deepEqual(record.undo,{caret:at,exact:true});
        else assert.equal(left?after.end:after.start,at);
      }
    }
    assert.deepEqual(errors,[]);
    await p.close();
  }
  console.log(JSON.stringify(report,null,2));
}finally{
  await browser.close();
}
