import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.reads=[];
    window.ipc={postMessage:raw=>{
      const req=JSON.parse(raw);
      if(req.op==='readIndex')reads.push(req);
      if(req.op==='savePages')window.write=req;
      if(req.op!=='readWindow')return;
      const {first,count,id,documentId}=req;
      const pages=Array.from({length:count},(_,i)=>{
        const page=first+i;
        const text=('Sample '+page+'\n\n### Chapter '+page+'\n\nA **bold** example.\n\n').padEnd(126,'x')+'\n\n';
        return {page,text:text.repeat(512),offset:page*65536,next:(page+1)*65536};
      });
      queueMicrotask(()=>rillNative({type:'windowData',id,documentId,pages}));
    }};
  });
  await p.reload();
  await q('body[data-ready]').waitFor();
  await p.evaluate(async()=>{
    rillNative({type:'opened',name:'冷启动.md',large:true,page:0,offset:0,next:PAGE,size:40*PAGE,
      text:'Start.\n\n'.repeat(PAGE/8),documentId:4});
    await flow.jump({page:13,offset:9});
    window.firstField=active.field;
  });
  assert.equal(await f.inputValue(),'Sample 13');
  await k.insertText(' **早稿**');
  assert.ok(await p.evaluate(()=>paper.hasAttribute('data-context-pending')&&pageEdits.size===1));
  // A pending field could turn out to be a code example. Never render
  // Markdown from it provisionally or rewrite the stored patch on arrival.
  assert.equal(await q('#paper .editing strong').count(),0);
  const patch=await p.evaluate(()=>pageEdits.get(13).text);
  const top=await f.evaluate(el=>el.getBoundingClientRect().top);
  await f.evaluate(el=>el.setSelectionRange(1,5,'backward'));
  const release=()=>p.evaluate(()=>{
    const {id,first,documentId}=reads.shift();
    rillNative({type:'indexData',id,documentId,pages:[{page:first,fence:'',continued:false}]});
  });
  await release();
  await p.waitForFunction(()=>flow.cachedContext(12));
  await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending'));
  assert.ok(await q('#paper h3').filter({hasText:'Chapter 13'}).count());
  assert.ok(await q('#paper strong').filter({hasText:'bold'}).count());
  assert.equal(await p.evaluate(()=>pageEdits.get(13).text),patch);
  assert.ok(Math.abs(top-await f.evaluate(el=>el.getBoundingClientRect().top))<2);
  assert.deepEqual(await p.evaluate(()=>[active.field===firstField,document.activeElement===firstField,
    firstField.selectionStart,firstField.selectionEnd,firstField.selectionDirection,firstField.value,reads.length]),
    [true,true,1,5,'backward','Sample 13 **早稿**',0]);
  await f.evaluate(el=>el.setSelectionRange(0,0));
  await q('.inline-sheet strong').filter({hasText:'早稿'}).waitFor();
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  assert.equal(await f.inputValue(),'Sample 13');

  // Edit the first page of the new window, before its pre-page context
  // arrives. The stale line count must not be published to the index.
  await p.evaluate(async()=>{
    await flow.jump({page:17,offset:9});
    draw(128*216+9);
    window.firstField=active.field;
  });
  assert.equal(await f.inputValue(),'Sample 16');
  await k.insertText(' **首页**');
  await release();
  await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending'));
  assert.ok(await p.evaluate(()=>!flow.cachedContext(16)&&active.field===firstField&&
    firstField.value==='Sample 16 **首页**'&&!!paper.querySelector('h3')&&pageEdits.size===1));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);

  // Delay the next response until the input method owns marked text.
  await p.evaluate(async()=>{
    await flow.jump({page:21,offset:9});
    window.firstField=active.field;
    firstField.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    firstField.setRangeText('zhong',9,9,'end');
    firstField.dispatchEvent(new InputEvent('input',{isComposing:true,bubbles:true}));
  });
  await release();
  await p.waitForFunction(()=>!!flow.cachedContext(20));
  assert.ok(await p.evaluate(()=>active.field===firstField&&composing&&!dirty&&!pageEdits.size&&
    firstField.value==='Sample 21zhong'&&paper.hasAttribute('data-context-pending')));
  await f.evaluate(el=>{
    el.setRangeText('中文🌏',9,14,'end');
    el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'中文🌏'}));
  });
  await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending'));
  assert.ok(await p.evaluate(()=>active.field===firstField&&firstField.value==='Sample 21中文🌏'&&dirty));
  await k.insertText(' **定稿**');
  await q('#save').click();
  await p.waitForFunction(()=>!!window.write);
  assert.ok(await p.evaluate(()=>{
    const [{page,text,original}]=write.patches;
    return write.documentId===4&&write.patches.length===1&&page===21&&
      text===original.replace('Sample 21','Sample 21中文🌏 **定稿**');
  }));
});
