import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {source,formatted,selectHeading} from './support/stream-heading.mjs';

await test(async(p,k)=>{
  const start=async mode=>{
    await p.evaluate(text=>webOpen(new File([text],'相同文件名.md')),source);
    await p.evaluate(selectHeading,true);
    await p.waitForFunction(()=>!!streamSelection.current?.data);
    await p.evaluate(mode=>{
      const store=flow.store,read=store.fetch;
      const gate=new Promise(resolve=>window.release=resolve);
      const progress=streamSelection.current;
      window.complete=()=>!progress.formatting;
      window.downloads=[];
      downloadMarkdown=blob=>downloads.push(blob);
      // Capture the destination separately from the normal download.
      webCopy.available=()=>true;
      webCopy.save=()=>downloads.push('as');
      store.fetch=async(first,count)=>{
        if(first===1&&count===1){
          window.stalled=true;
          await gate;
          if(mode==='error')throw Error('未能读取行首');
        }
        return read(first,count);
      };
    },mode);
    await k.press('Control+3');
    await p.waitForFunction(()=>window.stalled);
    await k.press('Control+s');
    assert.equal(await p.evaluate(()=>downloads.length),0,'must not download an earlier snapshot');
  };
  for(const mode of ['success','error','cancel','switch','as']){
    // Switch files in place so a pending Blob worker keeps its WebKit
    // document while the previous selection is cancelled.
    await p.evaluate(()=>{
      loadFile({name:'空白.md',text:''});
      window.stalled=false;
    });
    await start(mode);
    if(mode==='cancel')await k.press('Escape');
    if(mode==='switch')await p.evaluate(text=>webOpen(new File([text],'相同文件名.md')),source+'新');
    if(mode==='as'){
      await k.press('Control+Shift+s');
      await k.press('Control+s');
      assert.equal(await p.evaluate(()=>downloads.length),0);
    }
    await p.evaluate(()=>release());
    await p.waitForFunction(()=>complete());
    const result=await p.evaluate(async expected=>{
      const text=async blob=>new TextDecoder('utf-8',{ignoreBOM:true}).decode(await blob.arrayBuffer());
      return {saved:downloads.length,destination:downloads[0]==='as'?'as':downloads.length?'download':'none',
        exact:!downloads.length||downloads[0]==='as'||await text(downloads[0])===expected,
        same:await text(patchedWebDocument(browserFile,sortedPatches()))===expected,dirty,toast:$('#toast').textContent};
    },mode==='success'||mode==='as'?formatted(3):mode==='switch'?source+'新':source);
    const success=mode==='success'||mode==='as';
    const {toast,...rest}=result;
    assert.deepEqual(rest,{saved:success?1:0,destination:mode==='as'?'as':success?'download':'none',
      exact:true,same:true,dirty:success},mode);
    if(mode==='error')assert.match(toast,/未能读取行首.*未保存/);
    if(mode==='cancel')assert.match(toast,/未保存/);
  }
});
console.log('Deferred heading saves wait for the right document, selection and successful format');
