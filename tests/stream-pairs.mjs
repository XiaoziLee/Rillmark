import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,_f,q)=>{
  p.setDefaultTimeout(9000);
  const ready=()=>p.waitForFunction(()=>!!streamSelection.current?.data&&!flow.reading);
  for(const raw of [false,true]){
    if(raw){await p.reload();await q('body[data-ready]').waitFor()}
    await p.evaluate(async raw=>{
      Object.assign(pairSettings,{markup:true,quote:true,bracket:true});
      const prefix='\ufeff序😀*',tail='*后\r\n\r'+'x'.repeat(2200000);
      const body='*中👩🏽‍💻\r\n'+'a'.repeat(raw?8192:65536)+'\r尾*';
      const source=(a,b)=>prefix+a+body+b+tail;
      await webOpen(new File([source('','')],'配对.md'));
      state.raw=raw;
      const start={page:0,offset:prefix.length-1},page=raw?0:1;
      await flow.jump({page,offset:1});
      const end={page,offset:pagePlain((await flow.store.fetch(page,1))[0].text,page).indexOf('*后')};
      if(end.offset<0)throw Error('missing selection boundary');
      window.exact=async(a='',b='',blob=patchedWebDocument(browserFile,sortedPatches()))=>
        new TextDecoder('utf-8',{ignoreBOM:true}).decode(await blob.arrayBuffer())===source(a,b);
      window.originalSelection=body.replace(/\r\n?/g,'\n');
      window.downloads=[];
      downloadMarkdown=blob=>downloads.push(blob);
      streamSelection.select(raw?start:end,raw?end:start);
    },raw);
    await ready();
    const verify=async(a='',b='')=>{
      const result=await p.evaluate(async([a,b])=>{
        const item=streamSelection.current;
        return [dirty,await exact(a,b),item?.data?.text===originalSelection,
          item?.span.direction,document.activeElement.id,pageEdits.size];
      },[a,b]);
      assert.deepEqual(result,[!!a,true,true,raw?'forward':'backward','stream-selection',a?raw?1:2:0]);
    };
    await verify();
    // Three consecutive marker keys nest at the same text boundaries.
    await k.type('*');await verify('*','*');
    await k.type('[');await verify('*[',']*');
    await k.type('"');await verify('*["','"]*');
    await k.press('Control+s');
    assert.ok(await p.evaluate(()=>downloads.length===1&&exact('*["','"]*',downloads[0])));
    for(const [a,b] of [['*[',']*'],['*','*'],['','']]){
      await k.press('Control+z');await ready();await verify(a,b);
    }
    await k.press('Control+y');await ready();await verify('*','*');
    await k.press('Control+z');await ready();await verify();
    // A confirmed, non-cancellable key can differ from its proposal.
    await p.evaluate(()=>{
      const f=document.activeElement;
      for(const [type,data] of [['beforeinput','s'],['input','【']])
        f.dispatchEvent(new InputEvent(type,{bubbles:true,inputType:'insertText',data}));
    });
    await verify('【','】');
    await k.press('Control+z');await ready();await verify();
    // A stale endpoint must not fall through to replacing the entire range.
    await p.evaluate(()=>{streamSelection.current.data.text+='x'});
    await k.type('=');assert.ok(await p.evaluate(()=>!dirty&&!!streamSelection.current&&exact()));
  }
  // Both endpoints are exactly on a page seam, with three unchanged
  // middle pages. Keep endpoints on the same two history records.
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(async()=>{
    pairSettings.markup=true;
    const prefix='a'.repeat(65536),body='b'.repeat(3*65536),tail='c'.repeat(2200000);
    window.seam=async key=>{
      const bytes=await patchedWebDocument(browserFile,sortedPatches()).arrayBuffer();
      return new TextDecoder().decode(bytes)===prefix+key+body+key+tail;
    };
    await webOpen(new File([prefix,body,tail],'端点.md'));
    streamSelection.select({page:0,offset:65536},{page:4,offset:0});
  });
  await ready();await k.type('=');await ready();
  assert.ok(await p.evaluate(()=>{
    const job={};pageHistory.pendingHistory(job);
    const t=job.spans.undo[0];
    return t.changes.length===2&&!!mappedFormatSelection(t,t.changes)&&seam('=');
  }));
  await k.press('Control+z');await ready();
  assert.ok(await p.evaluate(()=>!dirty&&seam('')));
});
console.log('Typed pairs preserve source and selection across mounted controls, page seams and nested undo');
