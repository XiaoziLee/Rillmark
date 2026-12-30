import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const start='### Field notes\r\n\r\n',row='shore '.repeat(39)+'\r\n\r\n';
  const intro='**First crossing** $x^2$ !';
  const gap=65536-start.length-intro.length-4;
  const lead=start+row.repeat(Math.floor(gap/row.length))+'a'.repeat(gap%row.length)+'\r\n\r\n'+intro;
  assert.equal(Buffer.byteLength(lead),65536);
  const first=lead+'[sea](./sea.png)sea level\r\n\r\n';
  await p.evaluate(async prefix=>{
    const file=new File([prefix,'harbor '.repeat(380000)],'Shore.md');
    const c=document.createElement('canvas');c.width=32;c.height=18;
    window.ipc.postMessage=async raw=>{
      const {op,id,first,count,documentId,path}=JSON.parse(raw);
      if(op==='image')return receiveImage(path,c.toDataURL());
      if(!['readWindow','readIndex','readMath'].includes(op))return;
      const pages=await readWebPages(file,first,count);
      rillNative({type:op==='readWindow'?'windowData':op==='readMath'?'mathData':'indexData',id,documentId,pages});
    };
    rillNative({type:'opened',documentId:531,...await readWebPage(file,0)});
  },first);
  const jump=async(page,offset=0)=>{
    await p.evaluate(({page,offset})=>flow.jump({page,offset},undefined,false),{page,offset});
    await p.waitForFunction(()=>!pageBusy&&!flow.reading&&!paper.hasAttribute('data-context-pending'));
  };
  await jump(5);
  await jump(2,1700);
  assert.equal(await p.evaluate(()=>flow.store.pieces[0].page),1);
  await jump(1);
  const pos=await p.evaluate(()=>{
    const rect=paper.querySelector('.flow-run img')?.getBoundingClientRect(),pane=scrollPane.getBoundingClientRect();
    return [flow.store.pieces[0].page,!!rect&&rect.top>=pane.top&&rect.bottom<pane.bottom,dirty];
  });
  assert.deepEqual(pos,[0,true,false]);
  await q('.flow-run strong').filter({hasText:'First crossing'}).click();
  assert.equal(await q('.inline-sheet img').count(),1);
  assert.equal(await q('.inline-sheet msup').count(),1);
  await q('.inline-sheet img').click();
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'sea');
  await k.insertText('dawn');
  assert.ok(await p.evaluate(()=>state.text.includes('![dawn](./sea.png)sea level')&&dirty));
  await k.press('Meta+z');
  await p.waitForFunction(()=>!dirty&&!flow.reading&&!!active?.field);
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'sea');
});
console.log('Backward Mac jumps to a cached page head bring the preceding half of a broken image back into view');
