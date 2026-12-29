import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// Deliberately hold the index request: a cold jump must accept a click
// immediately, even before it knows whether this is a Markdown paragraph.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.ipc={postMessage:raw=>{
      const msg=JSON.parse(raw);
      if(msg.op==='readIndex'){window.indexRequest=msg;return}
      if(msg.op!=='readWindow')return;
      const {id,first,count,documentId}=msg;
      const pages=Array.from({length:count},(_,i)=>{
        const page=first+i,text=page===19?window.line:'x'.repeat(65536);
        return {page,text,offset:page*65536,next:(page+1)*65536};
      });
      queueMicrotask(()=>rillNative({type:'windowData',id,documentId,pages}));
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(async()=>{
    syntaxFeatures.emoji=true;
    window.line='i'.repeat(2048-6)+':rose:'+'TARGET'+'i'.repeat(65536-2054);
    rillNative({type:'opened',name:'长行.md',large:true,page:0,offset:0,next:PAGE,size:60*PAGE,
      text:'x'.repeat(PAGE),documentId:9});
    await flow.jump({page:19,offset:2048},undefined,false);
  });
  const spot=await p.evaluate(()=>{
    const node=blocks.find(b=>b.node.textContent.includes('TARGET')).node;
    const range=document.createRange();
    const i=node.textContent.indexOf('TARGET');
    range.setStart(node.firstChild,i);range.setEnd(node.firstChild,i+1);
    const rect=range.getBoundingClientRect();
    return [rect.left+1,rect.top+rect.height/2,node.classList.contains('context-pending'),indexRequest.first];
  });
  assert.deepEqual(spot.slice(2),[true,18]);
  await p.mouse.click(spot[0],spot[1]);
  assert.deepEqual(await p.evaluate(()=>flow.cursor()),{page:19,offset:2048});
  await k.press('Delete');
  assert.ok(await p.evaluate(()=>pageEdits.size===1&&pageEdits.get(19)?.text===line.replace('TARGET','ARGET')));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  assert.ok(await p.evaluate(()=>flow.store.pieces.find(s=>s.page===19).raw===line));
});
console.log('Cold click before the index arrives targets the exact source glyph, including literal emoji aliases');
