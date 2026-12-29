import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// No AppKit save panel, printing, or real sharing. Hold the native window
// reply until the user has issued Save and tried to publish an older state.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.outbox=[];
    window.ipc={postMessage:raw=>{
      const packet=JSON.parse(raw);
      outbox.push(packet);
      if(packet.op==='readWindow'){
        const {id,documentId,first,count}=packet;
        readWebPages(disk,first,count).then(pages=>rillNative({type:'windowData',id,documentId,pages}));
      }
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(async()=>{
    const prefix='\ufeff前😀',head=prefix+'甲\r\n';
    const fill='a'.repeat(6*65536-new TextEncoder().encode(head).length);
    const tail='\r\n\r结尾\n\n'+'t'.repeat(2200000);
    window.disk=new File([head+fill+'末尾'+tail],'跨段.md');
    window.expected=prefix+'新🌱稿'+tail;
    rillNative({type:'opened',documentId:4,...await readWebPage(disk,0)});
    const gate=new Promise(resolve=>window.release=resolve);
    const store=flow.store,fetch=store.fetch;
    store.fetch=async(first,count,...args)=>{
      if(!first&&count===4)await gate;
      return fetch(first,count,...args);
    };
    streamSelection.select({page:6,offset:2},{page:0,offset:3});
  });
  const menu=command=>p.evaluate(command=>rillNative({type:'menu',command}),command);
  await k.insertText('新🌱');
  await menu('save');
  async function retained(command){
    const snapshot=await p.evaluate(()=>({
      focused:document.activeElement.id,dirty,pageBusy,pending:streamInput.pending,
      visible:!!document.querySelector('#export-panel,dialog[open]'),
      commands:outbox.filter(m=>['savePages','streamExport','print','share','import','convert'].includes(m.op)).map(m=>m.op)
    }));
    assert.deepEqual(snapshot,{focused:'stream-selection',dirty:false,pageBusy:false,pending:true,visible:false,commands:[]},command);
  }
  await retained('save waits');
  for(const action of ['mac-text','mac-plain-html','mac-image','mac-pdf','mac-html','mac-presets',
    'mac-import','print','export','share-file','share-selection']){
    await menu(action);await retained(action);
  }
  await k.press('Meta+p');await retained('Command+P');
  await k.insertText('稿');
  await p.evaluate(()=>release());
  await p.waitForFunction(()=>outbox.some(m=>m.op==='savePages'));
  assert.ok(await p.evaluate(async()=>{
    const saves=outbox.filter(m=>m.op==='savePages');
    if(saves.length!==1||saves[0].documentId!==4||streamInput.pending)return false;
    const pages=await readWebPages(disk,0,7);
    for(const patch of saves[0].patches){
      if(patch.original!==pages[patch.page].text)return false;
      pages[patch.page].text=patch.text;
    }
    disk=new File([...pages.map(p=>p.text),disk.slice(pages.at(-1).next)],disk.name);
    const raw=new TextDecoder('utf-8',{ignoreBOM:true}).decode(await disk.arrayBuffer());
    rillNative({type:'opened',documentId:5,saved:true,...await readWebPage(disk,0)});
    return raw===expected&&!dirty;
  }));
  await menu('share-file');
  assert.ok(await p.evaluate(()=>outbox.some(m=>m.op==='share'&&m.kind==='file'&&m.documentId===5)));
  await menu('mac-pdf');await q('#print-settings').waitFor();
  await k.press('Escape');await q('#print-settings').waitFor({state:'hidden'});
});
console.log('Mac publication commands keep pending replacements and deferred Save bound to the live selection');
