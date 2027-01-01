import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(8000);
  await quoteDocument(p,q);
  await p.evaluate(()=>{
    const post=window.ipc.postMessage;
    window.ipc.postMessage=async raw=>{
      if(JSON.parse(raw).op==='readWindow'){
        window.requests++;
        await window.gate;
      }
      return post(raw);
    };
  });
  let documentId=171;
  const position=()=>p.evaluate(()=>active.start+active.field.selectionStart);
  for(const [left,right] of [['Water 🌙','Water XX'],['- River','- Morning'],['> Prior','> Longer words'],
    ['### Tide','### Low water'],['Random','- 他人']]){
    const head='a'.repeat(65536-Buffer.byteLength(left)-4)+'\n\n'+left+'\r\n';
    const rest=right+'\n\n- 南岸 末行\r- 右岸';
    const start=head.length-1;
    const open=async(offset,ready,page=0)=>{
      await p.evaluate(async({source,offset,page,documentId})=>{
        window.requests=0;
        window.gate=new Promise(r=>window.releasePage=r);
        window.disk=new File([source+'\r\n\r\n'+'Dust\r\n\r\n'.repeat(335000)],'Shore.md');
        rillNative({type:'opened',documentId,...await readWebPage(disk,page)});
        await flow.jump({page,offset});
      },{source:head+rest,offset,page,documentId:++documentId});
      await p.waitForFunction(()=>active?.field===document.activeElement&&requests>0);
      if(ready){
        await p.evaluate(()=>releasePage());
        await p.waitForFunction(()=>!flow.reading&&flow.store.pieces.length>1);
      }
    };
    for(const key of ['ArrowDown','ArrowRight']){
      const at=start-1;
      await open(at,true);
      await k.press(key);
      const expected=await position(),offset=expected-start;
      assert.ok(offset>=0&&offset<=right.length,JSON.stringify({key,left,offset}));
      await open(at,false);
      await k.press(key);await k.insertText('风');
      assert.ok(await p.evaluate(()=>streamInput.pending&&!dirty&&requests===1));
      await p.evaluate(()=>releasePage());
      await p.waitForFunction(()=>!flow.reading&&!streamInput.pending);
      assert.equal(await position(),expected+1,JSON.stringify({key,left,offset}));
      const changes=await p.evaluate(()=>sortedPatches().map(({page,text,original})=>
        [page,text===original.slice(0,text.indexOf('风'))+'风'+original.slice(text.indexOf('风')),text.indexOf('风')]));
      assert.deepEqual(changes,[[1,true,offset]]);
      await k.press('Meta+z');
      await p.waitForFunction(()=>!flow.reading&&!dirty);
      assert.equal(await position(),expected);
      await k.press('Meta+Shift+z');
      await p.waitForFunction(()=>!flow.reading&&dirty);
      assert.equal(await position(),expected+1);
    }
    // Start on page 1 and bring back the preceding CRLF. Neither
    // direction may turn the previous heading markers into live text.
    for(const key of ['ArrowLeft','ArrowUp']){
      await open(0,false,1);
      await k.press(key);await k.insertText('潮');
      assert.ok(await p.evaluate(()=>streamInput.pending&&!dirty));
      await p.evaluate(()=>releasePage());
      await p.waitForFunction(()=>!flow.reading&&!streamInput.pending);
      const prefix=left.match(/^(?:### |- |> )/)?.[0]??'';
      const offset=start-1-(key==='ArrowUp'?left.length-prefix.length:0);
      assert.equal(await position(),offset+1);
      const changes=await p.evaluate(()=>sortedPatches().map(({page,text})=>[page,text.slice(-30)]));
      assert.deepEqual(changes,[[0,(head.slice(0,offset)+'潮'+head.slice(offset)).slice(-30)]]);
      await k.press('Meta+z');
      await p.waitForFunction(()=>!flow.reading&&!dirty);
      assert.equal(await position(),offset);
    }
  }
});
console.log('A delayed Mac page step uses the same text column, markers, byte interval and history as a warm step');
