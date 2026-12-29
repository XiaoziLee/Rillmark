import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// Keep both insertions inside the 650 ms coalescing window. Undo is a
// transaction boundary even when it exposes the previous typing group.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const large of [false,true]){
    const chain=await p.evaluate(async large=>{
      const text='山\n\n'+(large?'x'.repeat(PAGE-5):'');
      rillNative({type:'opened',name:'新分支.md',documentId:large?2:1,text,large,
        size:large?PAGE*40:5,offset:0,next:PAGE,page:0});
      draw(1);
      const snapshots=[];
      async function act(action){
        const f=active.field;
        if(action==='undo'||action==='redo'){
          rillNative({type:'menu',command:action});
          await Promise.resolve();
        }else{
          const back=action==='delete';
          const opts={bubbles:true,inputType:back?'deleteContentBackward':'insertText',data:back?null:action};
          f.dispatchEvent(new InputEvent('beforeinput',{...opts,cancelable:true}));
          f.setRangeText(back?'':action,f.selectionStart-Number(back),f.selectionEnd,'end');
          f.dispatchEvent(new InputEvent('input',opts));
        }
        snapshots.push(state.text.split('\n')[0]);
      }
      for(const item of ['月','delete','undo','风','undo','undo','redo','redo'])await act(item);
      return snapshots;
    },large);
    assert.deepEqual(chain,['山月','山','山月','山月风','山月','山','山月','山月风'],large?'paged':'ordinary');
  }
});
console.log('Mac typing immediately after undo starts a fresh change in ordinary and disk-backed text');
