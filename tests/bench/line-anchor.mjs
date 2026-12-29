// Compare two already built, self-contained HTML files. No build or network
// access. Use an in-memory File to isolate wrapping and window changes.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {cpus} from 'node:os';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const paths=process.argv.slice(2).map(file=>resolve(file));
assert.equal(paths.length,2,'node tests/bench/line-anchor.mjs previous.html current.html');
const viewport={width:1040,height:800},bytes=4*1024*1024;
const sha=async path=>createHash('sha256').update(await readFile(path)).digest('hex');
const builds=await Promise.all(paths.map(async path=>({sha256:await sha(path),runs:[]})));
const order=[0,1,1,0],browser=await chromium.launch();
try{
  for(const index of order){
    const page=await browser.newPage({viewport});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(pathToFileURL(paths[index]).href);
    await page.waitForSelector('body[data-ready]');
    const result=await page.evaluate(async bytes=>{
      const frame=()=>new Promise(done=>requestAnimationFrame(done));
      const round=x=>+x.toFixed(1);
      const size=text=>new TextEncoder().encode(text).length;
      const open=async parts=>{
        const file=new File(parts,'单行.md');
        if(file.size!==bytes)throw Error('Unexpected fixture length '+file.size);
        await webOpen(file);
      };
      const view=scrollPane.getBoundingClientRect();
      // Find the first letter itself, even if the same paragraph already
      // covers the viewport. Never infer visibility from a block height.
      function markerY(label){
        const walk=document.createTreeWalker(paper,NodeFilter.SHOW_TEXT);
        while(walk.nextNode()){
          const node=walk.currentNode,i=node.data.indexOf(label);
          if(i<0)continue;
          const range=document.createRange();
          range.setStart(node,i);range.setEnd(node,i+1);
          const rect=range.getBoundingClientRect();
          return rect.top+rect.height/2-view.top;
        }
        throw Error('Unprojected marker '+label);
      }
      const visible=y=>y>=0&&y<view.height;
      const jumps=[],seams=[];
      const a='i'.repeat(2048)+'NARROW'+'中'.repeat(2042);
      const b='中'.repeat(2048)+'WIDEST'+'i'.repeat(2042);
      await open(['x'.repeat(19*PAGE),a,b,'x'.repeat(bytes-19*PAGE-size(a+b))]);
      // Warm both targets before sampling repeated local jumps. Read the
      // actual glyph rectangle only after recording both time intervals.
      for(let i=-2;i<20;i++){
        const second=i&1,label=second?'WIDEST':'NARROW';
        const start=performance.now();
        if(!await flow.jump({page:19,offset:2048+second*4096},undefined,false))
          throw Error('Failed to seek');
        const jump=performance.now()-start;
        await frame();await frame();
        const elapsed=performance.now()-start,y=markerY(label);
        if(i>=0)jumps.push({label,y:round(y),visible:visible(y),jump:round(jump),elapsed:round(elapsed)});
      }
      // Page 1 contains 2,048 fewer UTF-16 units than an ASCII page.
      // On a 0–2 -> 2–4 rebind, page 2 wraps at a new source character.
      for(const [left,right] of [['i','中'],['中','i'],['x','x']]){
        const tail=left.repeat(2048)+right.repeat(1500)+'TARGET'+right.repeat(542);
        const page='x'.repeat(PAGE-size(tail))+tail;
        const point={page:2,offset:page.indexOf('TARGET')};
        for(const edit of [false,true]){
          await open(['x'.repeat(2*PAGE-3072),'中'.repeat(1024),page,'x'.repeat(bytes-3*PAGE)]);
          await flow.jump({page:1,offset:2488},undefined,false);
          await flow.jump(point,undefined,edit);
          if(flow.store.pieces[0].page!==0)throw Error('Window moved prematurely');
          function position(){
            if(!edit)return markerY('TARGET');
            const field=active?.field;
            if(!field||!field.value.slice(field.selectionStart).startsWith('TARGET'))
              throw Error('Caret no longer precedes the requested text');
            return caretY(field)-view.top;
          }
          scrollPane.scrollTop+=position()-300;
          const before=position(),start=performance.now();
          while(flow.store.pieces[0].page!==2||flow.reading||paper.hasAttribute('data-context-pending')){
            if(performance.now()-start>10000)throw Error('Window failed to rebind');
            await frame();
          }
          await frame();await frame();
          const elapsed=performance.now()-start,after=position();
          if(dirty||pageEdits.size||flow.store.pieces.length!==3)throw Error('Unintended edit or window expansion');
          seams.push({left,right,edit,before:round(before),after:round(after),visible:visible(after),elapsed:round(elapsed)});
        }
      }
      return {paneHeight:view.height,jumps,seams};
    },bytes);
    assert.deepEqual(errors,[]);
    builds[index].runs.push(result);
    await page.close();
    assert.equal(await sha(paths[index]),builds[index].sha256,'HTML changed during the test');
  }
  console.log(JSON.stringify({node:process.version,system:process.platform+' '+process.arch,cpu:cpus()[0]?.model,
    chromium:browser.version(),viewport,bytes,order,builds},null,2));
}finally{await browser.close()}
