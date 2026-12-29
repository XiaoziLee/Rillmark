import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k)=>{
  await p.evaluate(async()=>{
    const prefix='\ufeff前😀',tail='\r\n\r结尾\n\n'+'t'.repeat(2200000);
    const run='a'.repeat(65536-new TextEncoder().encode(prefix).length);
    window.original=prefix+run+'末尾'+tail;
    window.selected=run+'末尾';
    window.exact=async value=>{
      const data=await patchedWebDocument(browserFile,sortedPatches()).arrayBuffer();
      return new TextDecoder('utf-8',{ignoreBOM:true}).decode(data)===(value==null?original:prefix+value+tail);
    };
    await webOpen(new File([original],'跨输入框.md'));
    await flow.jump({page:1,offset:2});
    window.pick=()=>streamSelection.select({page:1,offset:2},{page:0,offset:3});
  });
  // Do not yield to timers between selection and the first browser event.
  for(const action of ['cut','paste','insertText','deleteContentBackward']){
    const ready=await p.evaluate(action=>{
      pick();
      const field=document.activeElement,clipboardData=new DataTransfer();
      const options={bubbles:true,cancelable:true};
      const event=['cut','paste'].includes(action)
        ?new ClipboardEvent(action,{...options,clipboardData})
        :new InputEvent('beforeinput',{...options,inputType:action,data:action==='insertText'?'字':null});
      // Firefox gives synthetic ClipboardEvents their own data store.
      if(action==='paste')event.clipboardData.setData('text/plain','新👩🏽‍💻');
      field.dispatchEvent(event);
      return event.defaultPrevented&&dirty&&
        (action!=='cut'||event.clipboardData.getData('text/plain')===selected);
    },action);
    assert.ok(ready,action+' must be handled immediately');
    const expected=action==='paste'?'新👩🏽‍💻':action==='insertText'?'字':'';
    assert.ok(await p.evaluate(value=>exact(value),expected));
    await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&streamSelection.current?.data);
    assert.ok(await p.evaluate(()=>exact(null)));
    assert.equal(await p.evaluate(()=>streamSelection.current.span.direction),'backward');
  }
  assert.ok(await p.evaluate(()=>{
    streamSelection.select({page:0,offset:2},{page:1,offset:2});
    return !!streamSelection.current?.reason&&!streamSelection.current?.data&&!dirty;
  }),'Never expose half a surrogate as an editable selection');
});
console.log('A mounted cross-field selection is ready before its first input, cut or paste');
