import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {coldEdge} from './helpers/mac-cold-edge.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(8000);
  const open=await coldEdge(p,q);
  await p.evaluate(()=>{
    const post=window.ipc.postMessage;
    window.saves=[];
    window.ipc.postMessage=raw=>{
      const data=JSON.parse(raw);
      if(data.op==='savePages')saves.push(data.patches);
      if(data.op!=='readWindow'||!window.hold)return post(raw);
      window.complete=(fail=false)=>{
        window.hold=false;
        if(fail)rillNative({type:'windowData',id:data.id,documentId:data.documentId,message:'Unavailable'});
        else post(raw);
      };
    };
  });
  const tail='### Shore\r\n\r\nWater 👩🏽‍💻';
  let id=0;
  const start=async()=>{
    await open(tail,++id);
    await p.evaluate(()=>draw(2));
    await p.waitForFunction(()=>!flow.reading&&document.activeElement===active?.field);
  };
  const move=async key=>{
    await p.evaluate(()=>{window.hold=true;window.complete=null});
    await k.press(key);
    await p.waitForFunction(()=>!!window.complete);
    assert.equal(await p.evaluate(()=>document.activeElement.id),'mac-read-input');
  };
  const release=async()=>{
    await p.evaluate(()=>complete());
    await p.waitForFunction(()=>!flow.reading&&!streamInput.pending);
  };
  const patches=()=>p.evaluate(()=>sortedPatches().map(({page,text})=>[page,text]));
  await start();await move('Meta+ArrowDown');
  await k.insertText('河');await k.type('A');
  assert.deepEqual(await patches(),[]);
  assert.ok(await p.evaluate(()=>!canReplaceDocument()&&rillPrepareClose(1,documentId)===0));
  await release();
  assert.deepEqual(await patches(),[[39,tail+'河A']]);
  await k.press('Meta+z');await p.waitForFunction(()=>!dirty&&!flow.reading);
  await move('Meta+ArrowUp');await k.insertText('上');await release();
  assert.deepEqual(await patches(),[[0,'上'+'Start.\n\n'.repeat(8192)]]);
  await k.press('Meta+z');await p.waitForFunction(()=>!dirty&&!flow.reading);

  // A read success or failure cannot use provisional marked syllables.
  const cdp=p.context().browser().browserType().name()==='chromium'?await p.context().newCDPSession(p):null;
  for(const fail of [false,true]){
    await start();await move('Meta+ArrowDown');
    await k.insertText('A');
    if(cdp)await cdp.send('Input.imeSetComposition',{text:'shui',selectionStart:4,selectionEnd:4});
    else await p.evaluate(()=>document.activeElement.dispatchEvent(
      new CompositionEvent('compositionstart',{bubbles:true,data:'shui'})));
    await p.evaluate(fail=>complete(fail),fail);
    await p.waitForFunction(()=>windowPending.size===0||!!indexReply);
    assert.ok(await p.evaluate(()=>!dirty&&streamInput.pending&&document.activeElement.id==='mac-read-input'));
    if(cdp)await cdp.send('Input.insertText',{text:'水'});
    else await p.evaluate(()=>document.activeElement.dispatchEvent(
      new CompositionEvent('compositionend',{bubbles:true,data:'水'})));
    await p.waitForFunction(()=>!flow.reading&&!streamInput.pending);
    if(fail){
      assert.equal(await q('#stream-input-recovery textarea').inputValue(),'A水');
      await q('#stream-input-recovery button').click();
      assert.deepEqual(await patches(),[]);
    }else{
      assert.deepEqual(await patches(),[[39,tail+'A水']]);
      await k.press('Meta+z');await p.waitForFunction(()=>!dirty&&!flow.reading);
    }
  }

  for(const key of ['Escape','Meta+z']){
    await start();await move('Meta+End');await k.type('ab');await k.press('Meta+s');
    await k.press(key);await release();
    assert.deepEqual(await patches(),[]);
    assert.ok(await p.evaluate(()=>!saves.length&&!dirty&&!streamInput.pending&&
      active.field===document.activeElement&&active.start+active.field.selectionStart===2));
  }
  await start();await move('Meta+ArrowDown');
  await k.insertText('保留 <x>');await k.press('Meta+s');
  await p.evaluate(()=>complete(true));
  const dialog=q('#stream-input-recovery');
  assert.equal(await dialog.locator('textarea').inputValue(),'保留 <x>');
  assert.deepEqual(await patches(),[]);
  assert.ok(await p.evaluate(()=>!saves.length&&!dirty));
  await dialog.locator('button').click();

  await start();await move('Meta+End');
  await k.press('Backspace');await k.insertText('冰🌙');await k.press('Backspace');
  await k.press('Enter');await k.type('### ');await k.insertText('秋水');
  await k.press('Meta+s');
  assert.deepEqual(await patches(),[]);
  assert.ok(await p.evaluate(()=>!saves.length));
  await release();
  const result=await p.evaluate(()=>saves);
  assert.equal(result.length,1);
  assert.deepEqual(result[0],[{page:39,original:tail,text:'### Shore\r\n\r\nWater 冰\r\n### 秋水'}]);
});
console.log('Mac disk jumps keep input and explicit saves at the requested edge, with cancellation and failure recovery');
