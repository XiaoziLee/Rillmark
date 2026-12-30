import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f)=>{
  p.setDefaultTimeout(12000);
  async function open(emoji,offset,tail=false,raw=true){
    // Keep the same WebKit document alive across fixtures. A scroll frame
    // may still start an uncached Blob read after flow.reading goes idle.
    await p.waitForFunction(()=>!flow.reading&&!window.pendingReads);
    await p.evaluate(async({emoji,offset,tail,raw})=>{
      loadFile({name:'空白.md',text:''});
      window.failRead=false;
      const size=6*65536-new TextEncoder().encode([...emoji][0]).length;
      await webOpen(new File(['x'.repeat(size),emoji,'y'.repeat(2200000)],'窗口边界.md'));
      state.raw=raw;
      await flow.jump({page:tail?4:7,offset:100});
      const store=flow.store,read=store.fetch;
      const gate=new Promise(resolve=>window.release=resolve);
      window.pendingReads=0;
      store.fetch=async(...args)=>{
        window.pendingReads++;
        try{
          await gate;
          if(window.failRead)throw Error('测试读取失败');
          return await read(...args);
        }finally{window.pendingReads--}
      };
      window.preview=async()=>{
        const [a,b]=await read(5,2);
        return (pageEdits.get(5)?.text??a.text).slice(-8)+(pageEdits.get(6)?.text??b.text).slice(0,12);
      };
      await flow.jump({page:tail?5:6,offset});
    },{emoji,offset,tail,raw});
    assert.equal(await p.evaluate(()=>flow.store.pieces[0].page),tail?3:6);
    assert.equal(await p.evaluate(()=>active.field===document.activeElement),true);
  }
  const content=()=>p.evaluate(()=>preview());
  const resume=async()=>{
    await p.evaluate(()=>release());
    await p.waitForFunction(()=>!flow.reading);
  };
  for(const [emoji,key,offset,tail,expected,raw] of [
    ['🇦🇧🇨','Backspace',4,false,'🇦🇧',true],
    ['🇦🇧🇨','Delete',2,false,'🇦🇧',false],
    ['👩🏽','Backspace',2,false,'',false],
    ['👩🏽','Delete',65532,true,'',true],
    ['👩‍💻','Backspace',3,false,'',true],
    ['e\u0301','Backspace',1,false,'',true],
    ['e\u0301','Delete',65535,true,'',false],
  ]){
    await open(emoji,offset,tail,raw);
    const original=await content();
    await k.press(key);
    assert.equal(await content(),original,'Nothing may be deleted before the neighbouring read completes');
    await resume();
    const result=await content();
    assert.equal(result.replace(/[xy]/g,''),expected,emoji+' '+key);
    const changes=await p.evaluate(()=>Array.from(pageEdits.values(),e=>[e.original,e.text].map(
      s=>s.replace(/[^xy]/g,''))));
    for(const [before,after] of changes)assert.ok(before===after,'Adjacent text must remain unchanged');
    await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&!flow.reading);
    assert.equal(await content(),original);
    await k.press('Control+y');
    await p.waitForFunction(()=>dirty&&!flow.reading);
    assert.equal(await content(),result);
  }
  // Two real keystrokes while the same read is pending. Undo remains per key.
  await open('🇦🇧🇨',4);
  await k.press('Backspace');await k.press('Backspace');
  await resume();
  assert.equal((await content()).replace(/[xy]/g,''),'');
  await k.press('Control+z');
  assert.equal((await content()).replace(/[xy]/g,''),'🇦🇧');
  await k.press('Control+z');
  assert.equal((await content()).replace(/[xy]/g,''),'🇦🇧🇨');
  await open('👩🏽',2);
  await k.press('Backspace');
  await k.insertText('输入');
  await resume();
  assert.equal((await content()).replace(/[xy]/g,''),'👩🏽输入','Typing supersedes a delayed read');
  for(const cancel of ['selection','escape','failure','tooLong']){
    await open(cancel==='tooLong'?'👩'+'\u0301'.repeat(5000):'👩🏽',2);
    const original=await content();
    await k.press('Backspace');
    if(cancel==='selection')await f.evaluate(el=>el.setSelectionRange(3,4,'backward'));
    if(cancel==='escape')await k.press('Escape');
    if(cancel==='failure')await p.evaluate(()=>window.failRead=true);
    // A pending viewport frame may prepend page 5. The textarea can then
    // begin at a different grapheme boundary, even though both endpoints
    // still identify the same offsets on the original page numbered 6.
    const verify=async()=>{
      assert.equal(await content(),original,cancel);
      const span=cancel==='selection'?[3,4]:[2,2];
      const actual=await f.evaluate(el=>{
        const page=flow.store.pieces.find(p=>p.page===6);
        const base=active.start-page.start;
        return {focused:el===active.field&&el===document.activeElement,
          bound:el.value===state.text.slice(active.start,active.end),
          span:[base+el.selectionStart,base+el.selectionEnd],
          points:[flow.cursor(),flow.cursor(true)],
          backward:el.selectionStart!==el.selectionEnd&&el.selectionDirection==='backward',
          dirty,patches:pageEdits.size};
      });
      assert.deepEqual(actual,{focused:true,bound:true,span,points:span.map(offset=>({page:6,offset})),
        backward:cancel==='selection',dirty:false,patches:0},cancel);
    };
    await verify();
    await resume();await verify();
    await p.evaluate(()=>{
      flow.schedule();
      return new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    });
    await p.waitForFunction(()=>!flow.reading&&!window.pendingReads);
    await verify();
  }
});
console.log('Delayed neighbouring reads preserve graphemes, repeated deletes, undo and cancellation');
