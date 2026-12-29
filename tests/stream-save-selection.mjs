import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.requests=[];
    window.ipc={postMessage:s=>{
      const req=JSON.parse(s);
      requests.push(req);
      if(req.op==='readWindow'){
        const {documentId,id,first,count}=req;
        const reply=()=>Promise.all(Array.from({length:count},(_,i)=>readWebPage(window.source,first+i))).then(
          pages=>rillNative({type:'windowData',id,documentId,pages}));
        if(documentId===3)window.late=reply;
        else reply();
      }
    }};
  });
  await p.reload();
  await q('body[data-ready]').waitFor();
  await p.evaluate(async()=>{
    const row='Row '.padEnd(1022,'a')+'\r\n';
    window.source=new File([row.repeat(64*45)],'保存.md');
    rillNative({type:'opened',documentId:1,liveSave:true,...await readWebPage(source,0)});
    await flow.jump({page:0,offset:0});
  });
  await k.insertText('x'.repeat(300));
  await k.press('Control+s');
  await f.evaluate(el=>el.setSelectionRange(0,0));
  await k.insertText('y');
  await p.evaluate(()=>{
    streamSelection.select({page:20,offset:12},{page:0,offset:2});
    const {id}=requests.find(r=>r.op==='liveSavePages');
    rillNative({type:'liveSave',status:'prepared',documentId:1,id});
  });
  await p.waitForFunction(()=>requests.some(r=>r.op==='finishLiveSave'));
  const length=await p.evaluate(async()=>{
    const {id,patches,page}=requests.find(r=>r.op==='finishLiveSave');
    if(patches.length!==1||page!==0||patches[0].text!=='y'+patches[0].original)
      throw Error('未保留保存期间的编辑');
    window.oldSelection=streamSelection.current.data.text;
    window.source=new File(['x'.repeat(300),source],source.name);
    const first=await readWebPage(source,0);
    rillNative({...first,type:'opened',documentId:2,liveSave:true,saved:true,
      live:{id,documentId:1,positions:[{from:0,page:0,offset:0}],patches:[
        {page:0,offset:0,next:first.next,original:first.text,text:'y'+first.text}]}});
    return oldSelection.length;
  });
  assert.ok(length>1000000);
  const restored=async()=>{
    await p.waitForFunction(()=>!pageBusy&&documentId===2&&!!streamSelection.current?.data);
    // Page 20 now starts 300 bytes earlier in the original text. That
    // prefix contains one CRLF, so only 299 logical units were added.
    assert.deepEqual(await p.evaluate(()=>streamSelection.current.span),{
      start:{page:0,offset:2},end:{page:20,offset:311},direction:'backward'});
    assert.ok(await p.evaluate(()=>dirty&&streamSelection.current.data.text===oldSelection&&state.text.length<4*65536));
  };
  await restored();
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!streamSelection.current);
  await k.press('Control+Shift+z');
  await restored();
  assert.ok(await p.evaluate(async()=>{
    const store={total:2,fetch:async page=>[{page,text:page?'wrong':'😀'}]};
    const edits=new Map(),valid=()=>true;
    const opts={store,edits,valid,page:0,offset:2,text:'expected',direction:'forward'};
    try{await streamSpan.remap(opts);return false}catch{return true}
  }));
  // Escape cancels only the selection refresh after the atomic save.
  await k.press('Control+s');
  await p.evaluate(async()=>{
    const {id}=requests.filter(r=>r.op==='liveSavePages').at(-1);
    rillNative({type:'liveSave',status:'prepared',documentId:2,id});
    window.source=new File(['y',source],source.name);
    const first=await readWebPage(source,0);
    rillNative({...first,type:'opened',documentId:3,liveSave:true,saved:true,
      live:{id,documentId:2,positions:[{from:0,page:0,offset:0}],patches:[]}});
  });
  await p.waitForFunction(()=>pageBusy&&!!window.late);
  await k.press('Escape');
  await p.waitForFunction(()=>!pageBusy);
  await p.evaluate(()=>window.late());
  assert.ok(await p.evaluate(()=>!dirty&&!streamSelection.current&&state.text.startsWith('yxxxx')));
});
