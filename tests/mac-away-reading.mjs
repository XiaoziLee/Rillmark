import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macAwaySave} from './helpers/mac-away-save.mjs';

for(const action of ['read','type','fail'])await test(async(p,k,f,q)=>{
  const {finish,visible,changed,point,undo}=await macAwaySave(p,k,q);
  if(action==='type'){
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
  }
  await finish(action!=='fail');
  if(action==='type'){
    await p.waitForFunction(()=>window.reply&&flow.reading);
    await k.insertText('晴');
    await p.evaluate(()=>reply());
    await visible();
    await changed('Blue','晴');await undo();
    assert.deepEqual(await p.evaluate(()=>flow.cursor()),point('Blue'));
    return;
  }
  await p.waitForFunction(()=>!pageBusy&&!pendingSave&&!flow.reading&&!active&&
    flow.parkedField===document.activeElement&&scrollPane.scrollTop+scrollPane.clientHeight>=scrollPane.scrollHeight-2);
  assert.equal(await p.evaluate(()=>dirty),action==='fail');
  await k.insertText('新');await visible();
  assert.deepEqual(await p.evaluate(()=>[active.field.value,flow.cursor()]),['> 新 sky over the quiet lake',point('Blue',1)]);
  if(action==='read'){await changed('Blue','新');await undo()}
},{width:830,height:760});
console.log('Reading at the end of a file survives save or failure, and typing supersedes an unfinished return to the reader');
