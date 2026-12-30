// RILLMARK_ENGINE=webkit node tests/bench/mac-image-typing.mjs [candidate.html] [baseline.html]
// One warm document per sample. Measure input plus layout, excluding startup.
import {browserType} from '../browser.mjs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

async function measure(browser,html){
  const p=await browser.newPage({viewport:{width:1040,height:800}});
  await p.addInitScript(()=>{
    window.__rillMac=true;window.ipc={postMessage(){}};
  });
  await p.goto(pathToFileURL(html).href);
  await p.locator('body[data-ready]').waitFor();
  const report=await p.evaluate(async()=>{
    const times=[];
    const intro='图集 ![潮水][c302] **潮汐** 正文';
    const text=intro+'\n\n'+Array.from({length:1800},(_,i)=>'[c'+i+']: ./assets/shore-'+i+'.png "Over the sea, under the sky, along the river"').join('\n');
    const old=call;
    let scans=0;
    call=r=>{if(r.op==='scanReferences')scans++;return old(r)};
    loadFile({name:'Test.md',text});
    const c=document.createElement('canvas');c.width=40;c.height=28;
    receiveImage('./assets/shore-302.png',c.toDataURL());
    draw(intro.length);
    const img=paper.querySelector('.inline-sheet img');
    await img.decode();
    for(let i=0;i<34;i++){
      const t=performance.now();
      if(!document.execCommand('insertText',false,'潮'))throw Error('input failed');
      const width=paper.querySelector('.inline-caret').getBoundingClientRect().left;
      if(!width)throw Error('caret missing');
      if(i>=4)times.push(performance.now()-t);
    }
    call=old;
    times.sort((a,b)=>a-b);
    return {scans,characters:text.length,stable:img.isConnected,medianMs:times[15],p95Ms:times[28],
      exact:serialized()===text.replace(intro,intro+'潮'.repeat(34))};
  });
  assert.ok(report.exact&&report.stable);
  await p.close();
  return report;
}
const [candidate='dist/index.html',baseline]=process.argv.slice(2);
const browser=await browserType.launch();
try{
  for(let i=0;i<6;i++){
    const order=baseline?(i%2?['candidate','baseline']:['baseline','candidate']):['candidate'];
    for(const name of order){
      const report=await measure(browser,name==='candidate'?candidate:baseline);
      console.log(JSON.stringify({pair:i+1,name,...report}));
      if(name==='candidate')assert.equal(report.scans,1);
    }
  }
}finally{await browser.close()}
