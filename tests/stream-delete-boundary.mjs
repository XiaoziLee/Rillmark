import assert from 'node:assert/strict';
import {test} from './browser.mjs';

for(const mode of ['confirm','cancel','failure'])await test(async(p,k,_f,q)=>{
  p.setDefaultTimeout(10000);
  await p.evaluate(async mode=>{
    const side='\ufeff左🇨🇳',left='\ufeff左'+'a'.repeat(3*PAGE-new TextEncoder().encode(side).length);
    const middle='x'.repeat(7*PAGE-4),right='\r\n右\r尾'+'t'.repeat(2300000);
    const source=left+'🇨🇳'+middle+'👩🏽‍💻'+right;
    await webOpen(new File([source],'扩展删除.md'));
    const first=new Promise(resolve=>window.release=resolve),adjacent=new Promise(resolve=>window.more=resolve);
    const store=flow.store,fetch=store.fetch;
    window.reads=[];
    store.fetch=async(...args)=>{
      const [page,n]=args;
      if(page===3&&n===4)await first;
      if(page===2&&n===1){
        reads.push(page);await adjacent;
        if(mode==='failure')throw Error('mock fault');
      }
      if(page===10&&n===1)reads.push(page);
      return fetch(...args);
    };
    window.saved=[];
    downloadMarkdown=blob=>saved.push(blob);
    window.exact=async edited=>{
      const expected=edited?left+'稿🌏'+right:source;
      const content=async blob=>new TextDecoder('utf-8',{ignoreBOM:true}).decode(await blob.arrayBuffer());
      const current=patchedWebDocument(browserFile,sortedPatches());
      return expected===await content(current)&&(!edited||expected===await content(saved[0]));
    };
    streamSelection.select({page:9,offset:PAGE-4},{page:3,offset:0});
  },mode);
  await k.press('Backspace'); // selected text only
  await k.press('Backspace'); // the preceding flag is outside the loaded pages
  await k.press('Control+s');
  await p.evaluate(()=>release());
  await p.waitForFunction(()=>reads.includes(2));
  assert.ok(await p.evaluate(()=>streamInput.pending&&!dirty&&!saved.length));
  if(mode==='cancel'){
    await k.press('Control+z');
    await p.evaluate(()=>more());
    await p.waitForFunction(()=>!streamInput.pending&&!!streamSelection.current?.data);
    assert.ok(await p.evaluate(()=>!dirty&&!saved.length&&exact(false)));
    return;
  }
  await k.insertText('稿🌏');
  if(mode==='failure'){
    await p.evaluate(()=>more());
    assert.equal(await q('#stream-input-recovery textarea').inputValue(),'稿🌏');
    assert.ok(await p.evaluate(()=>!dirty&&!saved.length&&!pageEdits.size&&exact(false)));
    return;
  }
  assert.ok(await p.evaluate(()=>{
    const event=new ClipboardEvent('cut',{bubbles:true,cancelable:true,clipboardData:new DataTransfer()});
    const target=document.activeElement;
    target.dispatchEvent(event);
    target.dispatchEvent(new InputEvent('beforeinput',{inputType:'deleteByCut',bubbles:true,cancelable:true}));
    return event.defaultPrevented&&!event.clipboardData.getData('text/plain');
  }));
  const send=type=>p.evaluate(type=>document.activeElement.dispatchEvent(new InputEvent(type,
    {bubbles:true,cancelable:false,inputType:'deleteContentForward'})),type);
  await send('beforeinput');
  await p.evaluate(()=>more());
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.ok(await p.evaluate(()=>!dirty&&!saved.length&&streamInput.pending));
  await send('input'); // resolve a deletion spanning the modifier and joiner on the next page
  await p.waitForFunction(()=>!streamInput.pending&&dirty&&saved.length===1);
  assert.ok(await p.evaluate(()=>reads.includes(10)&&exact(true)));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!!streamSelection.current?.data);
  assert.ok(await p.evaluate(()=>streamSelection.current.data.text==='x'.repeat(7*PAGE-4)&&exact(false)));
});
console.log('Additional deletion reads keep the flag, emoji, cancellation, composition and pending save together');
