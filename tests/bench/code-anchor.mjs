// Compare the same displayed Rust token before and after a newly mounted
// fragment changes height. Only generated text is opened. No clipboard use.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const files=process.argv.slice(2);
assert.equal(files.length,2,'node tests/bench/code-anchor.mjs previous.html current.html');
const hash=async path=>createHash('sha256').update(await readFile(path)).digest('hex');
const viewport={width:1040,height:800},order=[0,1,1,0];
const builds=await Promise.all(files.map(async path=>({sha256:await hash(path),runs:[]})));
const browser=await chromium.launch();
try{
  for(const i of order){
    const p=await browser.newPage({viewport}),errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.goto(pathToFileURL(files[i]).href);
    await p.waitForSelector('body[data-ready]');
    await p.evaluate(async()=>{
      const file=new File(['~~~~rust\r\n','let item = "🌏token";\r\n'.repeat(94000),'~~~~\r\n'],'代码边界.md');
      await webOpen(file);
      await flow.jump({page:19,offset:3145},undefined,false);
    });
    await p.waitForSelector('#paper .code-fragment code.language-rust');
    const result=await p.evaluate(async()=>{
      const b=blocks.find(b=>b.literal&&b.node.getBoundingClientRect().bottom>200);
      const token='🌏token',start=state.text.indexOf(token,b.start);
      const range=streamLiteral.range(b,start,start+token.length);
      if(range.toString()!==token)throw Error('Unexpected projection');
      range.startContainer.parentElement.scrollIntoView({block:'center'});
      const before=range.getBoundingClientRect(),top=scrollPane.scrollTop;
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      if(!b.node.isConnected||range.toString()!==token)throw Error('Token replaced');
      const after=range.getBoundingClientRect();
      return {x:before.left+1,y:before.top+before.height/2,before:before.top,after:after.top,
        dy:after.top-before.top,scrollDelta:scrollPane.scrollTop-top,expected:flow.store.point(start)};
    });
    await p.mouse.click(result.x,result.y);
    const hit=await p.evaluate(()=>active?.field&&!dirty&&flow.cursor());
    assert.ok(hit,'click did not enter an editable code field');
    result.actual=hit;
    result.exact=hit.page===result.expected.page&&hit.offset===result.expected.offset;
    assert.deepEqual(errors,[]);
    builds[i].runs.push(result);
    await p.close();
    assert.equal(await hash(files[i]),builds[i].sha256);
  }
  console.log(JSON.stringify({node:process.version,chromium:browser.version(),viewport,order,builds},null,2));
}finally{await browser.close()}
