import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q);
  for(const mode of ['ordinary','dense','disk']){
    const left='> Opening',at=left.length,tail='\r\n\nEnd';
    for(const [title,body] of [
      ['### North **bank**','North **bank**'],
      ['# 灯🌕 ###','灯🌕'],
      ['## C#','C#'],
      ['河岸 *灯*\n----','河岸 *灯*'],
      ['🌉\r\n====','🌉'],
    ]){
      const text='\ufeff'+left+'\n\r\n'+title+tail,joined='\ufeff'+left+body+tail;
      const check=await open(text,at,mode);
      if(title.includes('\n'))assert.equal(await f.evaluate(el=>el.dispatchEvent(new InputEvent('beforeinput',
        {inputType:'deleteContentForward',cancelable:true,bubbles:true}))),false);
      else await k.press('Delete');
      await check(joined,at);
      assert.equal(await p.evaluate(()=>active.block.kind),'quote');
      await k.insertText('🌱');await check('\ufeff'+left+'🌱'+body+tail,at+2);
      await k.press('Meta+z');await check(joined,at);
      await k.press('Meta+z');await check(text,at);
      await k.press('Meta+Shift+z');await check(joined,at);
    }
  }
});
console.log('Mac quote joins take the visible heading body, preserving inline markup and literal hashes');
