import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const padding='甲'.repeat(345000);
const prefix='\ufeff---\nsecret: invisible\n---\n# 首<!--内部-->页\r\n\r\n<!--内部-->\n\n';
const paragraph='**正文** ![月亮](./note.png) [链接](https://example.invalid)\r\n\r\n';
const lead=prefix+paragraph;
// The code opener is split across two disk reads. Its contained blank
// lines and Markdown punctuation must survive the plain-text projection.
const seam='a'.repeat(65536-Buffer.byteLength(lead+'\n\n~~'));
const fence='~~~rust\n## 代码\n\n**未格式化**\n~~~\n\n';
const long='~~~text\n'+padding+'\n\n# 源码\n'+padding+'\n~~~\n';
const source=lead+seam+'\n\n'+fence+long+'\n## 末尾\n';
const projected='首页\n正文 月亮 链接\n'+seam+'\n## 代码\n\n**未格式化**\n'+long.slice(8,-4)+'末尾\n';

await test(async(p,k,f,q)=>{
  const files=p.waitForEvent('filechooser');
  await q('#open').click();
  await (await files).setFiles({name:'草稿.md',mimeType:'text/markdown',buffer:Buffer.from(source)});
  await q('#paper.continuous .flow-run').first().waitFor();
  await k.press('Control+Home');
  await p.waitForFunction(()=>document.querySelector('textarea:focus'));
  await k.press('Control+End');
  await p.waitForFunction(()=>document.querySelector('textarea:focus')&&flow.cursor().page===flow.store.total-1);
  await k.insertText('未保存');
  await k.press('Control+Home');
  await p.waitForFunction(()=>document.querySelector('textarea:focus')&&flow.cursor().page===0);
  const exports=[];
  p.on('download',file=>exports.push(file));
  await k.press('Control+Shift+e');
  await p.evaluate(()=>{
    document.querySelector('#export-text').click();
    document.querySelector('#stream-export-progress button').click();
  });
  await q('#stream-export-progress').waitFor({state:'detached'});
  assert.equal(exports.length,0);
  assert.equal(await q('#toast').textContent(),'已取消导出');
  assert.equal(await q('#save').isEnabled(),true);
  const pending=p.waitForEvent('download',{timeout:15000});
  await q('#export').click();
  await q('#export-text').click();
  const result=await pending;
  assert.equal(result.suggestedFilename(),'草稿-导出.txt');
  const text=await readFile(await result.path(),'utf8');
  const expected=projected+'未保存\n';
  const mismatch=Array.from({length:Math.min(65536,text.length)},(_,i)=>i).find(i=>text[i]!==expected[i]);
  assert.ok(text===expected,JSON.stringify({len:text.length,expected:expected.length,
    mismatch,begin:text.slice(0,45),seam:text.slice(seam.length,seam.length+70),end:text.slice(-36)}));
  assert.doesNotMatch(await q('#toast').textContent(),/超长块保留源码/);
  assert.match(await q('#name').textContent(),/•/);
  assert.equal(await p.evaluate(()=>pageEdits.size),1);
});

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.log=[];
    window.failed=false;
    window.ipc={postMessage(raw){
      const event=JSON.parse(raw);
      const {op,id,action,index,first,count,documentId}=event;
      log.push(event);
      if(op==='readWindow'){
        const pages=Array.from({length:count},(_,i)=>({page:first+i,
          text:first+i===33?'# 结束\n':'正文\n\n'+'x'.repeat(65524)+'\n\n'}));
        queueMicrotask(()=>rillNative({type:'windowData',id,documentId,pages}));
      }else if(op==='streamExport'){
        const ack=action==='begin'?{next:0}:action==='finish'?{name:'新文档.txt'}:
          action==='cancel'?{cancelled:true}:failed?{message:'磁盘不可用'}:{next:index+1};
        queueMicrotask(()=>rillNative({type:'streamExport',id,...ack}));
      }
    }};
  });
  await p.reload();
  await q('body[data-ready]').waitFor();
  await p.evaluate(()=>rillNative({type:'opened',name:'长文.md',large:true,page:0,
    documentId:13,size:33*65536+10,text:'# 开头\n\n',offset:0,next:65536}));
  const launch=async()=>{
    await q('#export').click();
    await q('#export-text').click();
    await q('#stream-export-progress').waitFor({state:'detached',timeout:10000});
  };
  await launch();
  assert.match(await q('#toast').textContent(),/已导出 新文档/);
  assert.ok(await p.evaluate(()=>{
    const events=log.filter(e=>e.op==='streamExport'),chunks=events.filter(e=>e.action==='write');
    return events[0].action==='begin'&&events[0].format==='text'&&events.at(-1).action==='finish'&&
      events.every(e=>e.documentId===13)&&chunks.every((e,i)=>e.index===i&&e.text.length<=131073)&&
      chunks[0].text.startsWith('开头\n')&&chunks.at(-1).text.endsWith('结束\n')&&
      !log.some(e=>['save','savePages','draftPages'].includes(e.op));
  }));
  await p.evaluate(()=>{log.length=0;failed=true});
  await launch();
  assert.match(await q('#toast').textContent(),/磁盘不可用/);
  assert.equal(await p.evaluate(()=>log.filter(e=>e.op==='streamExport').at(-1).action),'cancel');
  assert.ok(await q('#save').isEnabled());
});
console.log('Streamed UTF-8 text export, complete blocks, cancellation and native acknowledgements OK');
