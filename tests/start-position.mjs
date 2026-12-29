import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// Replay actual launch ordering. The file and its restored directory
// arrive independently; neither a tree refresh nor a stale location hint
// should replace the selected text or modify the document.
await test(async(p,k,f,q)=>{
  const source='\ufeff# 标题\r\n\r\n启动后保留 🌏 选区\r\n';
  const plain=source.slice(1).replaceAll('\r\n','\n');
  const start=plain.indexOf('启动'),end=plain.indexOf('选区')+2;
  await p.addInitScript(({source,start,end})=>{
    window.outbox=[];
    window.ipc={postMessage:raw=>{
      const item=JSON.parse(raw);outbox.push(item);
      if(item.op!=='ready')return;
      queueMicrotask(()=>{
        rillNative({type:'openingFile',id:1});
        rillNative({type:'opened',name:'续写.md',documentId:1,text:source,size:new TextEncoder().encode(source).length,
          openingFolder:true,reopened:true,position:{start:{page:0,offset:start},end:{page:0,offset:end},
            backward:true,raw:true,large:false}});
        requestAnimationFrame(()=>rillNative({type:'folder',key:'root',name:'稿件',root:true,activeKey:'opened',
          entries:[{key:'opened',name:'续写.md',folder:false}]}));
      });
    }};
  },{source,start,end});
  await p.reload();
  await q('#workspace-tree [aria-current]').waitFor({state:'attached'});
  assert.equal(await q('#workspace-tree [aria-current]').innerText(),'续写.md');
  assert.deepEqual(await f.evaluate(n=>[n.value,n.selectionStart,n.selectionEnd,n.selectionDirection,
    n===document.activeElement,state.raw,dirty,serialized()]),[plain,start,end,'backward',true,true,false,source]);
  assert.deepEqual(await p.evaluate(()=>outbox.filter(m=>m.op==='save'||m.op==='draft')),[]);
  await k.insertText('接续');
  assert.equal(await f.inputValue(),plain.slice(0,start)+'接续'+plain.slice(end));
  await k.press('Control+z');
  assert.equal(await p.evaluate(()=>serialized()),source);
},{width:430,height:620});
console.log('Startup directory refresh preserves UTF-16 backward selection, source mode and original line endings OK');
