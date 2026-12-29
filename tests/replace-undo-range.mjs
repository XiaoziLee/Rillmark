import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// The common suffix of a replacement is outside the compact undo diff.
// It still belongs to the user's selection and to the post-edit caret.
await test(async(p,k,f)=>{
  for(const mode of ['plain','paragraphs','dense','large']){
    const old=mode==='paragraphs'?'甲\n\n乙尾':'甲👩🏽‍💻尾',next='甲中文🌏尾';
    const prefix=mode==='large'?'x'.repeat(65527):'开头 ';
    const text=prefix+old.replace('\n\n','\r\n\n')+' 下段\r\n\r\n';
    const suffix=mode==='dense'?'段落\r\r'.repeat(3000):mode==='large'?'段落\r\r'.repeat(270000):'尾行\r';
    await p.evaluate(async({mode,text,suffix,start,len})=>{
      if(mode==='large'){
        await webOpen(new File([text,suffix],'跨区替换.md'));
        await flow.jump({page:1,offset:0},undefined,false);
      }else loadFile({name:'替换.md',text:text+suffix});
      draw(start,start+len,{keepRange:true,direction:'backward'});
      const el=active.field;
      el.setSelectionRange(el.selectionStart,el.selectionEnd,'backward');
    },{mode,text,suffix,start:prefix.length,len:old.length});
    const selection=()=>p.evaluate(()=>[active.start+active.field.selectionStart,
      active.start+active.field.selectionEnd,active.field.selectionDirection]);
    const before=await selection();
    assert.deepEqual(before,[prefix.length,prefix.length+old.length,'backward']);
    await k.insertText(next);
    const after=await selection();
    assert.deepEqual(after.slice(0,2),Array(2).fill(prefix.length+next.length));
    await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&!!active?.field&&!flow.reading);
    assert.deepEqual(await selection(),before,mode);
    assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),old);
    await k.press('Control+y');
    await p.waitForFunction(()=>dirty&&!!active?.field&&!flow.reading);
    assert.deepEqual((await selection()).slice(0,2),after.slice(0,2),mode);
    await k.insertText('续');
    assert.ok(await p.evaluate(value=>state.text.includes(value),next+'续 下段'));
    await k.press('Control+z');await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&!pageEdits.size);
    if(mode!=='large')assert.ok(await p.evaluate(raw=>serialized()===raw,text+suffix));
  }
});
