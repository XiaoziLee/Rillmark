import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// A regular document remains an in-memory buffer until the next open, even
// when the UTF-8 bytes submitted for saving have just passed 2 MiB.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.ipc={postMessage:raw=>{
      const msg=JSON.parse(raw);
      if(msg.op==='save')window.snapshot=msg.text;
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  for(const [bytes,mode] of [[32,'none'],[32,'completed'],[65536,'pending'],[2*1024*1024,'late']]){
    const raw='\ufeff甲\r\n\r\n'+'x'.repeat(bytes-12)+'\r\n';
    assert.equal(Buffer.byteLength(raw),bytes);
    await p.evaluate(({text,mode})=>{
      window.snapshot=null;
      rillNative({type:'opened',documentId:1,name:'边界.md',text,large:false});
      draw(1);
      // Keep all three input events in one task so the normal 650 ms
      // typing merge window cannot mask a missing save boundary.
      const type=letter=>{
        const el=active.field;
        el.setRangeText(letter,el.selectionStart,el.selectionEnd,'end');
        el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:letter}));
      };
      type('乙');
      if(mode!=='none')saveFile();
      if(mode==='completed')rillNative({type:'saved',name:'边界.md'});
      type('丙');type('丁');
      if(mode==='late')rillNative({type:'saved',name:'边界.md'});
    },{text:raw,mode});
    if(mode==='none'){
      assert.ok(await p.evaluate(()=>snapshot===null&&dirty));
      await k.press('Control+z');
      assert.ok(await p.evaluate(text=>serialized()===text&&!dirty,raw));
      continue;
    }
    assert.ok(await p.evaluate(()=>snapshot.startsWith('\ufeff甲乙\r\n')&&dirty&&serialized().startsWith('\ufeff甲乙丙丁\r\n')));
    if(mode==='late')assert.match(await q('#toast').textContent(),/已保存 边界.md · 后续输入仍未保存/);
    if(mode==='completed')assert.doesNotMatch(await q('#toast').textContent(),/仍未保存/);
    await k.press('Control+z');
    if(mode==='pending'){
      assert.ok(await p.evaluate(()=>pendingSave&&serialized()===snapshot&&dirty));
      await p.evaluate(()=>rillNative({type:'saved',name:'边界.md'}));
    }
    if(mode==='pending')assert.doesNotMatch(await q('#toast').textContent(),/仍未保存/);
    assert.ok(await p.evaluate(()=>serialized()===snapshot&&!dirty),String(bytes));
    await k.press('Control+z');
    assert.ok(await p.evaluate(text=>serialized()===text&&dirty,raw));
    await k.press('Control+y');
    assert.ok(await p.evaluate(()=>serialized()===snapshot&&!dirty));
    await k.press('Control+y');
    assert.ok(await p.evaluate(()=>serialized()===snapshot.replace('甲乙','甲乙丙丁')&&dirty));
  }
});
