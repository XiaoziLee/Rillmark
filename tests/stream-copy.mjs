import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  const invalid=await p.evaluate(async()=>{
    const records=[{page:0,text:'\ufeff😀a\r'},{page:1,text:'\nb'}];
    const store={total:2,fetch:async()=>records};
    const sample=(offset,edits=new Map())=>streamSpan.read({store,edits,valid:()=>true,
      span:{start:{page:0,offset},end:{page:1,offset:1}}}).then(r=>r.text,e=>e.message);
    return [await sample(1),await sample(2,new Map([[0,{text:'x',original:'不匹配'}]])),await sample(2)];
  });
  assert.match(invalid[0],/变化/);
  assert.match(invalid[1],/变化/);
  assert.equal(invalid[2],'a\n\n');
  const result=await p.evaluate(async()=>{
    const source='\ufeff首段\r\n\r\n'+'甲😀乙\n**粗体**\r\n\r'.repeat(130000)+'末尾';
    await webOpen(new File([source],'复制.md'));
    const store=flow.store,initial=store.pieces;
    const data=await store.fetch(3,1);
    const entry=data[0];
    const text='额外编辑😀'+entry.text;
    pageEdits.set(3,{...entry,original:entry.text,text});
    const a={page:0,offset:0},b={page:20,offset:1};
    const last=(await store.fetch(20,1))[0];
    const lastText=pagePlain(last.text,20);
    b.offset=lastText.indexOf('甲')+1;
    const body=pagePlain(source,0);
    const bytes=new TextEncoder().encode(source);
    const prefix=(n)=>pagePlain(new TextDecoder('utf-8',{ignoreBOM:true}).decode(bytes.slice(0,n)),0);
    const expected=prefix(entry.offset)+'额外编辑😀'+body.slice(prefix(entry.offset).length,prefix(last.offset).length+b.offset);
    const copy=()=>{
      const e=new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:new DataTransfer()});
      document.activeElement.dispatchEvent(e);
      // Firefox can copy the supplied DataTransfer on construction.
      const clip=e.clipboardData;
      return [e.defaultPrevented,clip.getData('text/plain'),clip.getData('text/markdown')];
    };
    const waiting=async()=>{
      for(let i=0;i<300;i++){
        const item=streamSelection.current;
        if(item.data||item.reason)return;
        await new Promise(done=>setTimeout(done,5));
      }
      throw Error('选区超时');
    };
    streamSelection.select(b,a);
    const early=copy();
    await waiting();
    const [ok,plain,md]=copy();
    const matched=plain===expected&&md===expected;
    streamSelection.select(a,{page:39,offset:0});
    await waiting();
    const rejected=copy(),reason=streamSelection.current.reason;
    const changed=pageEdits.get(3).text===text;
    const noScroll=initial===store.pieces;
    let release;
    const delayed=new Promise(resolve=>release=resolve);
    const before=store.fetch;
    store.fetch=(...args)=>delayed.then(()=>before(...args));
    streamSelection.select(a,b);
    await new Promise(done=>setTimeout(done,30));
    loadFile({text:'新的正文',name:'新的文稿.md'});
    release();
    await new Promise(done=>setTimeout(done,30));
    return {early,ok,matched,rejected,reason,changed,noScroll,stale:!!streamSelection.current};
  });
  assert.deepEqual(result.early,[true,'','']);
  assert.ok(result.ok&&result.matched);
  assert.deepEqual(result.rejected,[true,'','']);
  assert.match(result.reason,/2 MiB/);
  assert.ok(result.changed&&result.noScroll&&!result.stale);
});
