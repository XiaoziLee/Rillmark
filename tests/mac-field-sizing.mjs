import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.ipc={postMessage(){}};
    const read=Object.getOwnPropertyDescriptor(Element.prototype,'scrollHeight').get;
    window.fieldReads=0;
    Object.defineProperty(HTMLTextAreaElement.prototype,'scrollHeight',{get(){
      if(this.closest('#paper .local-format'))window.fieldReads++;
      return read.call(this);
    }});
  });
  await p.setViewportSize({width:510,height:840});
  await p.reload();await q('body[data-ready]').waitFor();
  const measure=()=>p.evaluate(async()=>{
    await new Promise(requestAnimationFrame);
    const box=el=>el.getBoundingClientRect();
    const el=active.field,sheet=box(active.node.querySelector('.inline-sheet')),native=box(el);
    return {reads:fieldReads,css:CSS.supports('field-sizing','content'),sizing:el.style.fieldSizing,
      height:sheet.height,field:native.height,top:sheet.top,next:box(blocks[1].node).top,
      same:document.activeElement===el&&el.selectionStart===el.value.length&&el.selectionStart===el.selectionEnd};
  });
  for(const prefix of ['### ','> ','- [ ] ','- Parent\n  - ']){
    const row=prefix+'写入🌱'.repeat(18),text=row+'\n\nNext';
    await p.evaluate(({row,text})=>{
      loadFile({name:'Wrap.md',text});window.fieldReads=0;draw(row.length);
    },{row,text});
    const before=await measure();assert.ok(before.height>42);
    const added='量水位'.repeat(30);
    await k.insertText(added);
    const after=await measure();
    assert.ok(after.height>before.height&&after.next>before.next);
    for(const sample of [before,after]){
      assert.ok(sample.same&&Math.abs(sample.height-sample.field)<=1,JSON.stringify(sample));
      if(sample.css)assert.deepEqual([sample.reads,sample.sizing],[0,'content']);
    }
    await k.press('Meta+z');assert.equal(await f.inputValue(),row);
    const back=await measure();assert.equal(back.height,before.height);assert.equal(back.next,before.next);
    // The textarea may become the visible source during a pointer gesture.
    assert.ok(await p.evaluate(()=>{
      const el=active.field;localInline.clear(el);
      return el.clientHeight>=el.scrollHeight-1&&el.getBoundingClientRect().height>42;
    }));
    await k.press('Escape');assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }
});
console.log('Wrapped Mac headings, quotes and tasks avoid hidden field reads and keep a full-height native source on reveal');
