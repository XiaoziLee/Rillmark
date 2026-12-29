import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f)=>{
  p.setDefaultTimeout(12000);
  const cluster='👩🏽‍💻';
  const selected=()=>f.evaluate(el=>[
    el.value.slice(el.selectionStart,el.selectionEnd),el.selectionDirection,
    caretY(el)>=scrollPane.getBoundingClientRect().top&&caretY(el)<=scrollPane.getBoundingClientRect().bottom]);
  for(const mode of ['live','source','dense']){
    const source='x'.repeat(4095)+'Q'+cluster+'XY';
    await p.evaluate(async({mode,source})=>{
      const body=source+'y'.repeat(18000);
      if(mode==='dense')loadFile({name:'连续段落.md',text:body+'\n\n段落'.repeat(3000)});
      else await webOpen(new File([body,'z'.repeat(2200000)],'连续长行.md'));
      if(mode==='source')toggleSource();
      draw(4096,4096,{left:true});
    },{mode,source});
    assert.equal(await p.evaluate(()=>active.end),4096);
    assert.ok(await f.evaluate(el=>{
      const event=new KeyboardEvent('keydown',{key:'ArrowRight',shiftKey:true,
        bubbles:true,cancelable:true,isComposing:true});
      el.dispatchEvent(event);
      return !event.defaultPrevented&&el===active.field;
    }),'Do not capture IME candidate movement');
    await k.press('Shift+ArrowRight');
    assert.deepEqual(await selected(),[cluster,'forward',true],mode);
    await k.press('Backspace');
    assert.ok(await p.evaluate(()=>state.text.startsWith('x'.repeat(4095)+'QXY')),mode);
    await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&!!active?.field);
    assert.ok(await p.evaluate(source=>state.text.startsWith(source),source));
    assert.equal((await selected())[0],cluster);
    await p.evaluate(()=>draw(4095,4096,{left:true}));
    await k.press('Shift+ArrowRight');
    assert.deepEqual(await selected(),['Q'+cluster,'forward',true]);
    const owner=await f.elementHandle();
    await k.press('Shift+ArrowRight');
    assert.equal((await selected())[0],'Q'+cluster+'X');
    assert.ok(await owner.evaluate(el=>document.activeElement===el),'Keep native selection in one field');
    await k.press('Shift+ArrowLeft');
    assert.equal((await selected())[0],'Q'+cluster);
    await k.insertText('跨段');
    assert.ok(await p.evaluate(()=>state.text.startsWith('x'.repeat(4095)+'跨段XY')));
    await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&!!active?.field);
    assert.equal((await selected())[0],'Q'+cluster);
  }
  await p.evaluate(async()=>{
    await webOpen(new File(['x'.repeat(65534),'e\u0301','Q','z'.repeat(2200000)],'反向.md'));
    toggleSource();
    await flow.jump({page:1,offset:1});
    draw(65536);
  });
  assert.equal(await p.evaluate(()=>active.start),65536);
  await k.press('Shift+ArrowLeft');
  assert.deepEqual(await selected(),['e\u0301','backward',true]);
  await k.press('Delete');
  assert.ok(await p.evaluate(()=>state.text.startsWith('x'.repeat(65534)+'Qz')));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!!active?.field);
  assert.deepEqual((await selected()).slice(0,2),['e\u0301','backward']);
});
console.log('Shift and horizontal arrows extend a selection across virtual fields without deleting the wrong neighbour');
