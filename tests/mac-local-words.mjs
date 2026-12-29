import {test} from './browser.mjs';
import assert from 'node:assert/strict';

// Do not answer requests for another page. Every word below belongs to a
// resolved row and there is a separator on both sides of the block.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.requests=[];
    window.ipc={postMessage:raw=>requests.push(JSON.parse(raw).op)};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  for(const block of ['### sunrise','> sunrise','- [ ] task\n  🌙 sunrise\n- [ ] next']){
    const saved=await p.evaluate(block=>{
      const start='Intro\n\n'+block+'\n\n';
      const text=start.padEnd(PAGE-new TextEncoder().encode(start).length+start.length,'a');
      rillNative({type:'opened',name:'早晨.md',large:true,page:0,offset:0,next:PAGE,size:40*PAGE,
        text,documentId:22});
      draw(text.indexOf('sunrise')+7);
      const t=active.field;
      window.originalField=t;requests.length=0;
      t.dispatchEvent(new KeyboardEvent('keydown',{key:'d',code:'KeyD',metaKey:true,bubbles:true,cancelable:true}));
      return [t.value.slice(t.selectionStart,t.selectionEnd),active.field===t,requests.includes('readWindow')];
    },block);
    assert.deepEqual(saved,['sunrise',true,false]);
    await k.insertText('晨光');assert.equal(await f.inputValue(),block.replace('sunrise','晨光'));
    await k.press('Meta+z');assert.equal(await f.inputValue(),block);
    await f.evaluate(t=>t.setSelectionRange(t.value.indexOf('sunrise')+7,t.value.indexOf('sunrise')+7));
    await k.press('Meta+Shift+d');assert.ok(!(await f.inputValue()).includes('sunrise'));
    await k.press('Meta+z');assert.equal(await f.inputValue(),block);
  }
});
