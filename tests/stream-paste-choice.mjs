import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k)=>{
  await p.evaluate(async()=>{
    const prefix='\ufeff前😀',tail='\r\n\r结尾\n\n'+'x'.repeat(2200000);
    const selected='甲'.repeat(21840)+'a'.repeat(6)+'末尾';
    if(new TextEncoder().encode(prefix+selected.slice(0,-2)).length!==65536)throw Error('bad fixture');
    const original=prefix+selected+tail;
    await webOpen(new File([original],'剪贴板.md'));
    await flow.jump({page:1,offset:2});
    window.checkPaste=async text=>{
      const bytes=await patchedWebDocument(browserFile,sortedPatches()).arrayBuffer();
      return new TextDecoder('utf-8',{ignoreBOM:true}).decode(bytes)===(text==null?original:prefix+text+tail);
    };
    window.choosePaste=(mode,plain='茶',markdown='**茶**')=>{
      streamSelection.select({page:1,offset:2},{page:0,offset:3});
      const field=document.activeElement;
      if(mode)field.dispatchEvent(new KeyboardEvent('keydown',{key:'v',shiftKey:true,bubbles:true,
        ctrlKey:mode==='Control',metaKey:mode==='Meta'}));
      const e=new ClipboardEvent('paste',{clipboardData:new DataTransfer(),bubbles:true,cancelable:true});
      if(plain)e.clipboardData.setData('text/plain',plain);
      if(markdown)e.clipboardData.setData('text/markdown',markdown);
      field.dispatchEvent(e);
      if(!e.defaultPrevented)throw Error('unhandled paste');
    };
  });
  for(const [key,text] of [['Meta','茶'],[null,'**茶**'],['Control','茶'],[null,'**茶**']]){
    await p.evaluate(key=>choosePaste(key),key);
    assert.ok(await p.evaluate(value=>checkPaste(value),text),String(key)+' paste must select the correct clipboard format');
    await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&streamSelection.current?.data);
    assert.equal(await p.evaluate(()=>streamSelection.current.span.direction),'backward');
    assert.ok(await p.evaluate(()=>checkPaste(null)));
  }
  await p.evaluate(()=>choosePaste('Meta',''));
  assert.ok(await p.evaluate(()=>!dirty&&!!streamSelection.current?.data));
  assert.ok(await p.evaluate(()=>checkPaste(null)));
});
console.log('Plain-paste shortcuts consume just one cross-page event and preserve the original on missing plain text');
