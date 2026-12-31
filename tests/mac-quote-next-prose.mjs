import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q);
  const long=Array.from({length:1400},(_,n)=>(n?(n%2?'\r\n':'\n'):'')+'倒影 '+n).join('');
  for(const mode of ['ordinary','dense','disk']){
    const left='> Opening',at=left.length;
    for(const [prose,tail] of [
      ['North **bank**\nmoss\r\n🌿','\r\n\nEnd'],
      ['甲  \r\n*乙*','\n\r\n### 夜'],
      ['第二段',''],
      ['','\n\n剩下的段落'],
      [long,'\r\n\r\nEnd'],
    ]){
      const text='\ufeff'+left+'\n\r\n'+prose+tail;
      const suffix=prose.split('\n').join('\n> ')+tail;
      const joined='\ufeff'+left+suffix;
      const check=await open(text,at,mode);
      if(prose.startsWith('甲'))assert.equal(await f.evaluate(el=>el.dispatchEvent(new InputEvent('beforeinput',
        {inputType:'deleteContentForward',cancelable:true,bubbles:true}))),false);
      else await k.press('Delete');
      await check(joined,at);
      assert.equal(await p.evaluate(()=>active.block.kind),'quote');
      await k.insertText('星');await check('\ufeff'+left+'星'+suffix,at+1);
      await k.press('Meta+z');await check(joined,at);
      await k.press('Meta+z');await check(text,at);
      await k.press('Meta+Shift+z');await check(joined,at);
    }
  }
  for(const mode of ['ordinary','dense','disk'])for(const tail of ['[TOC]','```md\n### Example\n```','> > nested','line\n'.repeat(14000)]){
    if(mode==='ordinary'&&tail.length>65536)continue;
    const source='> 甲\n\n'+tail;
    const check=await open(source,3,mode);
    await k.press('Delete');await check(source,3);
  }
});
console.log('Mac quote joins adopt every soft line of the next paragraph across layout sections, preserving inline markup and EOLs');
