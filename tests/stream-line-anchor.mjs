import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// A tall paragraph can occupy the whole viewport while the actual target
// is several hundred pixels outside it. Check the glyph, not the paragraph.
await test(async(p,k)=>{
  await p.evaluate(async()=>{
    window.markerBox=marker=>{
      const view=scrollPane.getBoundingClientRect();
      const walk=document.createTreeWalker(paper,NodeFilter.SHOW_TEXT);
      while(walk.nextNode()){
        const node=walk.currentNode,at=node.data.indexOf(marker);
        if(at<0)continue;
        const range=document.createRange();
        range.setStart(node,at);range.setEnd(node,at+1);
        const box=range.getBoundingClientRect();
        return {x:box.left+1,y:box.top+box.height/2,top:box.top-view.top,h:view.height};
      }
      throw Error('Target is not mounted: '+marker);
    };
    // Page 1 is 2,048 UTF-16 units shorter than an ASCII page. Moving the
    // window from pages 0–2 to 2–4 shifts all of page 2's virtual wraps.
    const pad='x'.repeat(2*PAGE-3072)+'中'.repeat(1024);
    window.openLine=async (left,right)=>{
      const tail=left.repeat(2048)+right.repeat(1500)+'WINDOW'+right.repeat(542);
      const page='x'.repeat(PAGE-new TextEncoder().encode(tail).length)+tail;
      window.target={page:2,offset:page.indexOf('WINDOW')};
      const last='中'.repeat(2048)+'TARGET'+'i'.repeat(2042);
      await webOpen(new File([pad,page,'x'.repeat(16*PAGE),last,'x'.repeat(30*PAGE)],'单行.md'));
    };
    await openLine('i','中');
    await flow.jump({page:19,offset:2048},undefined,false);
  });
  const spot=await p.evaluate(()=>markerBox('TARGET'));
  assert.ok(Math.abs(spot.top-spot.h*.35)<36,'middle jump missed the target glyph '+JSON.stringify(spot));
  await p.mouse.click(spot.x,spot.y);
  assert.deepEqual(await p.evaluate(()=>flow.cursor()),{page:19,offset:2048});
  await k.insertText('已改');
  assert.ok(await p.evaluate(()=>pageEdits.get(19).text.includes('已改TARGET')));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&active?.field&&flow.cursor().page===19);
  assert.deepEqual(await p.evaluate(()=>flow.cursor()),{page:19,offset:2048});

  for(const [left,right] of [['i','中'],['中','i'],['x','x']]){
    const at=await p.evaluate(async([left,right])=>{
      await openLine(left,right);
      await flow.jump({page:1,offset:2488},undefined,false);
      await flow.jump(target,undefined,false);
      scrollPane.scrollTop+=markerBox('WINDOW').top-300;
      return markerBox('WINDOW').top;
    },[left,right]);
    await p.waitForFunction(()=>flow.store.pieces[0].page===2&&!flow.reading&&!paper.hasAttribute('data-context-pending'));
    await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const now=await p.evaluate(()=>markerBox('WINDOW').top);
    assert.ok(Math.abs(at-now)<3,'reader glyph moved '+at+' → '+now+' ('+left+right+')');
    assert.deepEqual(await p.evaluate(()=>[pageEdits.size,!!active,dirty]),[0,false,false]);
  }
  await p.evaluate(()=>openLine('i','中'));
  const before=await p.evaluate(async()=>{
    await flow.jump({page:1,offset:2488},undefined,false);
    await flow.jump(target,undefined,false);
    // Simulate scrolling down to a specific line before the next frame
    // starts loading the neighbouring window. Keep a selection on screen.
    scrollPane.scrollTop+=markerBox('WINDOW').top-300;
    streamSelection.select({...target,offset:target.offset+6},target);
    return {first:flow.store.pieces[0].page,top:markerBox('WINDOW').top};
  });
  assert.equal(before.first,0);
  await p.waitForFunction(()=>flow.store.pieces[0].page===2&&!flow.reading&&
    !paper.hasAttribute('data-context-pending')&&streamSelection.current?.data);
  const after=await p.evaluate(()=>markerBox('WINDOW').top);
  assert.ok(Math.abs(after-before.top)<40,'a window change skipped the selected line '+before.top+' → '+after);
  assert.deepEqual(await p.evaluate(()=>[streamSelection.current.data.text,streamSelection.current.span.direction,
    flow.store.pieces.length,pageEdits.size]),['WINDOW','backward',3,0]);
  await k.press('Delete');
  await p.waitForFunction(()=>!!pageEdits.get(2));
  assert.ok(await p.evaluate(()=>!pageEdits.get(2).text.includes('WINDOW')));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&streamSelection.current?.data?.text==='WINDOW');
  const restored=await p.evaluate(()=>markerBox('WINDOW'));
  assert.ok(restored.top>0&&restored.top<restored.h,'undo left the selected line offscreen');

  // When the window is replaced underneath an editor we have a native
  // caret instead of DOM text. Keep the moving end of a reverse selection.
  for(const narrow of [false,true]){
    const original=await p.evaluate(async narrow=>{
      if(narrow)await openLine('中','i');
      await flow.jump({page:1,offset:2488},undefined,false);
      await flow.jump(target,{...target,offset:target.offset+6});
      const field=window.priorField=active.field;
      field.setSelectionRange(field.selectionStart,field.selectionEnd,'backward');
      field.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
      scrollPane.scrollTop+=caretY(field)-scrollPane.getBoundingClientRect().top-300;
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      const same=field===active.field&&flow.store.pieces[0].page===0&&composing&&!dirty;
      const y=caretY(field);
      field.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
      return {same,y};
    },narrow);
    assert.ok(original.same,'do not rebind while composing');
    await p.waitForFunction(()=>flow.store.pieces[0].page===2&&!flow.reading&&active?.field!==priorField);
    const rebound=await p.evaluate(()=>{
      const field=active.field;
      return {y:caretY(field),text:field.value.slice(field.selectionStart,field.selectionEnd),
        direction:field.selectionDirection,focused:field===document.activeElement};
    });
    assert.equal(rebound.text,'WINDOW');
    assert.equal(rebound.direction,'backward');
    assert.ok(rebound.focused);
    assert.ok(Math.abs(original.y-rebound.y)<3,'caret moved '+original.y+' → '+rebound.y);
    await k.insertText('更改');
    assert.ok(await p.evaluate(narrow=>pageEdits.get(2).text.includes(narrow?'i更改i':'中更改中'),narrow));
    await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&state.text.includes('WINDOW'));
  }
});
