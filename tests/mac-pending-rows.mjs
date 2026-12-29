import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.reads=[];
    window.ipc={postMessage:raw=>{
      const req=JSON.parse(raw);
      if(req.op==='readIndex')reads.push(req);
      if(req.op!=='readWindow')return;
      const {first,count,id,documentId}=req;
      const pages=Array.from({length:count},(_,i)=>{
        const page=first+i;
        const start=window.fixture+'\n\n';
        return {page,text:start.padEnd(126,'a').concat('\n\n').repeat(512),
          offset:page*65536,next:(page+1)*65536};
      });
      queueMicrotask(()=>rillNative({type:'windowData',id,documentId,pages}));
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const list='- first\n- [ ] second\n  details\n- [ ] second';
  for(const [n,fixture,kind] of [[13,list,'list'],[19,'> first\n>\n> second','quote'],[25,list,'code']]){
    await p.evaluate(async({n,fixture})=>{
      window.fixture=fixture;reads.length=0;
      rillNative({type:'opened',name:'行.md',large:true,page:0,offset:0,next:PAGE,size:40*PAGE,
        text:'Start.\n\n'.repeat(PAGE/8),documentId:n});
      const at=fixture.indexOf('second');
      await flow.jump({page:n,offset:at},{page:n,offset:at+6});
      window.originalField=active.field;
      window.originalText=state.text;window.originalStart=active.start;
      originalField.setSelectionRange(at,at+6,'backward');
    },{n,fixture});
    assert.equal(await f.inputValue(),fixture);
    assert.ok(await p.evaluate(()=>active.block.kind==='context-pending'));
    assert.equal(await q('.mac-structured').count(),0);
    await k.press('Control+x');await k.press('Meta+Alt+q');
    assert.equal(await f.inputValue(),fixture);
    await p.evaluate(code=>{
      const {id,first,documentId}=reads.shift();
      rillNative({type:'indexData',id,documentId,pages:[{page:first,continued:false,
        fence:code?'~~~':'',fenceLength:code?3:0,language:code?'md':''}]});
    },kind==='code');
    await p.waitForFunction(first=>flow.cachedContext(first),n-1);
    if(kind==='code'){
      await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending'));
      assert.equal(await q('.mac-live-task').count(),0);
      // The resolved fence shows more lines than the tentative list.
      // Check the *same* occurrence of the repeated word in source units.
      assert.ok(await p.evaluate(fixture=>{
        const {field,start,end,block}=active;
        const base=originalStart-start;
        return field===originalField&&field===document.activeElement&&field.selectionDirection==='backward'&&
          block.kind==='code'&&!!block.literal&&state.text===originalText&&!dirty&&!pageEdits.size&&
          field.value===originalText.slice(start,end)&&field.value.slice(base,base+fixture.length)===fixture&&
          field.selectionStart===base+fixture.indexOf('second')&&field.value.slice(...selection())==='second';
      },fixture));continue;
    }
    await p.waitForFunction(kind=>!paper.hasAttribute('data-context-pending')&&active?.block.kind===kind,kind);
    assert.ok(await p.evaluate(()=>active.field===originalField&&document.activeElement===originalField&&
      originalField.selectionDirection==='backward'&&originalField.value.slice(...selection())==='second'&&!dirty));
    if(kind==='list'){
      await k.press('Control+x');
      assert.equal(await f.inputValue(),fixture.replace('[ ]','[x]'));
      await k.press('Meta+]');assert.equal(await f.inputValue(),'- first\n  - [x] second\n    details\n- [ ] second');
    }else{
      assert.ok(await q('.mac-structured blockquote').count());
      await k.insertText('后来');assert.equal(await f.inputValue(),'> first\n>\n> 后来');
    }
  }
});
