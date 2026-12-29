import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.evaluate(async()=>{
    const file=new File(['# 第一行\n\n','a'.repeat(16*1024*1024),'\n\n结尾'],'保留.md');
    await webOpen(file);
    window.initialStore=flow.store;
    window.delayOpen=large=>{
      const other=new File([large?'x'.repeat(3*1024*1024):'新正文'],'新文件.md');
      const bytes=()=>new Promise((resolve,reject)=>{
        window.finishOpen=async fail=>{
          if(fail)reject(Error('读盘失败'));
          else resolve(await other.slice(0,65537).arrayBuffer());
          await result;
        };
      });
      const result=webOpen({name:other.name,size:other.size,arrayBuffer:bytes,slice:()=>({arrayBuffer:bytes})});
    };
    window.showSaveFilePicker=()=>new Promise((_,reject)=>{
      window.cancelPicker=()=>reject(new DOMException('cancel','AbortError'));
    });
  });
  const launch=async large=>{
    await p.evaluate(large=>{window.cancelPicker=null;delayOpen(large)},large);
    await q('#export').click();await q('#export-text').click();
    await q('#stream-export-progress[open]').waitFor();
  };
  const check=async()=>{
    assert.ok(await p.evaluate(()=>pageBusy&&paper.inert&&!dirty&&flow.store===initialStore&&
      state.name==='保留.md'&&browserFile.name==='保留.md'));
    assert.equal(await q('dialog[open]').count(),1);
  };
  for(const [large,fail] of [[false,false],[true,true],[true,false]]){
    await launch(large);
    await p.waitForFunction(()=>!!window.cancelPicker);
    await p.evaluate(fail=>finishOpen(fail),fail);
    await check();
    await p.evaluate(()=>cancelPicker());
    await p.waitForFunction(()=>!pageBusy);
    assert.ok(await p.evaluate(()=>!paper.inert&&flow.store===initialStore));
  }
  // The copy has actually reached close(). Losing the receipt now would
  // hide an uncertain write. Use a deliberately failed close.
  await p.evaluate(()=>{
    window.showSaveFilePicker=async()=>({
      name:'副本.txt',async getFile(){return new File([],'副本.txt',{lastModified:42})},
      async createWritable(){return {async write(){},async abort(){},async close(){
        await new Promise((_,reject)=>window.breakClose=()=>reject(Error('close failed')));
      }}}
    });
  });
  await launch(true);
  await q('#stream-source-continue').click({timeout:20000});
  await p.waitForFunction(()=>!!window.breakClose,null,{timeout:30000});
  await p.evaluate(()=>finishOpen(false));
  await check();
  await p.evaluate(()=>breakClose());
  await p.waitForFunction(()=>!pageBusy);
  assert.match(await q('#toast').textContent(),/未确认导出文件/);
  await p.evaluate(()=>webOpen(new File(['重试成功'],'新稿.md')));
  assert.equal(await q('#name').innerText(),'新稿.md');
});
console.log('Delayed short, large and failed opens preserve export lock, source and uncertain close receipt');
