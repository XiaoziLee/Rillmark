// Compare actual end-of-line input in one or more self-contained editor
// builds. "layout" includes an explicit layout flush, not a screen repaint.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
const paths=process.argv.slice(2);
if(!paths.length)paths.push('dist/index.html');
const browser=await chromium.launch(),letters='0123456789'.repeat(4);
const viewport={width:1040,height:800};
async function run(path){
  const page=await browser.newPage({viewport}),errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('dialog',d=>d.accept());
  await page.goto(pathToFileURL(path).href);await page.waitForSelector('body[data-ready]');
  await page.evaluate(()=>{
    let start;
    document.addEventListener('input',()=>start=performance.now(),true);
    document.addEventListener('input',event=>{
      if(event.target!==active?.field)return;
      const synchronous=performance.now()-start;
      active.node.getBoundingClientRect();
      samples.push({input:+synchronous.toFixed(3),layout:+(performance.now()-start).toFixed(3)});
    });
  });
  const result=[];
  for(const large of [false,true])for(const runs of [0,1,24]){
    const line='开头 '+(runs?'**重点** '.repeat(runs):'普通段落');
    await page.evaluate(async({line,large})=>{
      const source=line+'\n\n结尾\n\n';
      if(large)await webOpen(new File([source,'后续\n\n'.repeat(300000)],'长稿.md'));
      else loadFile({name:'短稿.md',text:source});
      draw(line.length);window.samples=[];
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    },{line,large});
    await page.keyboard.type(letters,{delay:8});
    const data=await page.evaluate(()=>({
      text:active.field.value,large:state.large,runs:active.node.querySelectorAll('strong').length,
      projected:!!active.node.querySelector('.inline-sheet'),samples
    }));
    assert.equal(data.text,line+letters);
    assert.equal(data.large,large);
    assert.equal(data.runs,runs);
    assert.equal(data.samples.length,letters.length);
    delete data.text;
    result.push(data);
    await page.evaluate(()=>loadFile({name:'新稿.md',text:''}));
  }
  assert.deepEqual(errors,[]);
  await page.close();return result;
}
try{
  const builds=await Promise.all(paths.map(async path=>({
    sha256:createHash('sha256').update(await readFile(path)).digest('hex'),results:[]
  })));
  for(const order of [Array.from(paths.keys()),Array.from(paths.keys()).reverse()]){
    for(const i of order)builds[i].results.push(await run(paths[i]));
  }
  console.log(JSON.stringify({chromium:browser.version(),viewport,builds}));
}finally{await browser.close()}
