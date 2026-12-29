import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,_f,q)=>{
  p.setDefaultTimeout(15000);
  for(const mode of ['saved','new-selection','failure']){
    if(mode!=='saved'){await p.reload();await q('body[data-ready]').waitFor()}
    await p.evaluate(async mode=>{
      // The first asterisk is the last byte of the previous page. The
      // selected text fits on one page but undo must restore both markers.
      const prefix='x'.repeat(65531)+'\r\n\r\n';
      const suffix='\r\n\r\n'+'余'.repeat(720000);
      const text=bold=>prefix+(bold?'**正文**':'正文')+suffix;
      await webOpen(new File([text(true)],'断开的定界符.md'));
      state.raw=true;
      await flow.jump({page:1,offset:1});
      streamSelection.select({page:1,offset:1},{page:1,offset:3});
      const item=streamSelection.current;
      const store=flow.store,read=store.fetch;
      const gate=new Promise(resolve=>window.release=resolve);
      window.saved=[];
      downloadMarkdown=blob=>saved.push(blob);
      window.exact=async(bold,blob=patchedWebDocument(browserFile,sortedPatches()))=>
        new TextDecoder().decode(await blob.arrayBuffer())===text(bold);
      window.idle=()=>!item.formatting;
      store.fetch=async(first,count)=>{
        if(!first&&count===1){
          window.waiting=true;
          await gate;
          if(mode==='failure')throw Error('无法读取前一段');
        }
        return read(first,count);
      };
    },mode);
    await p.waitForFunction(()=>!!streamSelection.current?.data);
    await k.press('Control+b');
    await p.waitForFunction(()=>window.waiting);
    await k.press('Control+s');
    assert.equal(await p.evaluate(()=>saved.length),0);
    if(mode==='new-selection')await p.evaluate(()=>streamSelection.select({page:1,offset:2},{page:1,offset:3}));
    await p.evaluate(()=>release());
    await p.waitForFunction(()=>idle());
    if(mode==='saved'){
      assert.ok(await p.evaluate(async()=>dirty&&saved.length===1&&await exact(false,saved[0])&&
        streamSelection.current?.data?.text==='正文'&&await exact(false)));
      await k.press('Control+z');
      await p.waitForFunction(()=>!dirty&&!flow.reading&&!!streamSelection.current?.data);
      assert.ok(await p.evaluate(()=>exact(true)));
    }else{
      assert.ok(await p.evaluate(()=>!dirty&&!saved.length&&!!streamSelection.current&&exact(true)));
      if(mode==='failure')assert.match(await q('#toast').textContent(),/无法读取前一段.*未保存/);
    }
  }
});
console.log('Bold toggles a split marker only after a verified prefix read, with a bound save');
