import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macAwaySave} from './helpers/mac-away-save.mjs';

for(const scroll of [false,true])await test(async(p,k,f,q)=>{
  const {finish,visible,changed,undo}=await macAwaySave(p,k,q);
  await p.evaluate(()=>{
    const post=ipc.postMessage;
    ipc.postMessage=raw=>{
      const {op,first}=JSON.parse(raw);
      if(op==='readWindow'&&first>40&&!window.reply){
        window.reply=()=>post(raw);
        return;
      }
      return post(raw);
    };
  });
  await finish(true);
  await p.waitForFunction(()=>window.reply&&flow.reading);
  // Match a delayed Markdown projection. Use the editor's own height
  // compensation, also used when a reference or a formula arrives.
  const [adjustment,drift]=await p.evaluate(()=>{
    const before=scrollPane.scrollTop,box=active.field.getBoundingClientRect();
    const restore=flow.holdField(),node=active.node;
    node.style.marginTop=(parseFloat(getComputedStyle(node).marginTop)+48)+'px';
    restore();
    return [scrollPane.scrollTop-before,active.field.getBoundingClientRect().top-box.top];
  });
  assert.ok(adjustment>=20&&Math.abs(drift)<=2,JSON.stringify({adjustment,drift}));
  if(scroll)await p.evaluate(()=>scrollPane.scrollTop+=56);
  await p.evaluate(()=>reply());
  await p.waitForFunction(()=>!pageBusy&&!pendingSave&&!flow.reading);
  assert.deepEqual(await p.evaluate(()=>[!!active,flow.parkedField===document.activeElement,
    scrollPane.scrollTop+scrollPane.clientHeight>=scrollPane.scrollHeight-2,dirty]),[scroll,!scroll,!scroll,false]);
  await k.insertText('风');await visible();
  await changed('Blue','风');await undo();
},{width:830,height:760});
console.log('An anchored reflow during save keeps the reading bookmark, and an actual scroll cancels it');
