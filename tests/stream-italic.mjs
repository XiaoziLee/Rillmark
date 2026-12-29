import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,_f,q)=>{
  p.setDefaultTimeout(15000);
  const ready=()=>p.waitForFunction(()=>!!streamSelection.current?.data&&!streamSelection.current.formatting&&!flow.reading);
  await p.evaluate(async()=>{
    const prefix='\ufeff保留 **粗体**\r\n\r\n前';
    const middle='甲🐱'+'a'.repeat(65536)+'乙',tail='后\n\n'+'余'.repeat(740000);
    const text=m=>prefix+m+middle+m+'\r\r'+m+'丙'+m+tail;
    await webOpen(new File([text('')],'斜体.md'));
    await flow.jump({page:0,offset:1});
    const pages=await flow.store.fetch(0,2);
    const offset=(p,word)=>pagePlain(pages[p].text,p).indexOf(word);
    window.snapshot=async(m,blob=patchedWebDocument(browserFile,sortedPatches()))=>{
      const actual=new TextDecoder('utf-8',{ignoreBOM:true}).decode(await blob.arrayBuffer());
      const item=streamSelection.current;
      return [actual===text(m),item?.data?.text===middle+m+'\n\n'+m+'丙',item?.span.direction,dirty];
    };
    downloadMarkdown=blob=>window.downloaded=blob;
    streamSelection.select({page:1,offset:offset(1,'丙后')+1},{page:0,offset:offset(0,'甲🐱')});
  });
  async function verify(m){
    await ready();
    assert.deepEqual(await p.evaluate(m=>snapshot(m),m),[true,true,'backward',!!m]);
  }
  await verify('');
  await k.press('Control+i');await verify('*');
  await k.press('Control+s');
  assert.deepEqual(await p.evaluate(()=>snapshot('*',downloaded)),[true,true,'backward',true]);
  await k.press('Control+z');await verify('');
  await k.press('Control+y');await verify('*');
  await q('#tools button[title^="斜体"]').click();await verify('');
  await p.evaluate(()=>executeEditorCommand('italic'));await verify('*');
  await p.evaluate(()=>document.activeElement.dispatchEvent(
    new InputEvent('beforeinput',{inputType:'formatItalic',bubbles:true,cancelable:true})));
  await verify('');
  await p.evaluate(()=>streamSelection.select({page:0,offset:5},{page:0,offset:7}));
  await ready();
  await k.press('Control+i');await ready();
  assert.equal(await p.evaluate(()=>dirty),false);
  assert.match(await q('#toast').textContent(),/语法/);
});
console.log('Cross-page italic toggles independently and preserves bold spans, mixed endings and the backward range');
