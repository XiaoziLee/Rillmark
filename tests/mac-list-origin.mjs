import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q);
  const labels=async(first,caption)=>{
    const list=await p.evaluate(()=>[...paper.querySelectorAll('ol')].filter(o=>o.getBoundingClientRect().height)
      .map(o=>[o.start,o.firstElementChild?.textContent.trim()]));
    assert.deepEqual(list[0],[first,caption]);
  };
  for(const mode of ['ordinary','dense','disk']){
    for(const [left,b,c] of [['> Entry',9,10],['Entry',1,1],['### Entry',9,10]]){
      const at=left.length,tail='\n\r\nEnd';
      const text='\ufeff'+left+'\n\r\n8. Pine\n'+b+'. Oak\r\n'+c+'. Fir'+tail;
      const one='\ufeff'+left+'Pine\r\n\n'+b+'. Oak\r\n'+c+'. Fir'+tail;
      const two='\ufeff'+left+'PineOak\n\r\n'+c+'. Fir'+tail;
      const check=await open(text,at,mode);
      await k.press('Delete');await check(one,at);await labels(8,'Oak');
      await k.press('Meta+z');await check(text,at);await labels(8,'Pine');
      await k.press('Meta+Shift+z');await check(one,at);await labels(8,'Oak');
      await k.press('Meta+/');assert.ok(await p.evaluate(()=>state.raw));
      await k.press('Meta+/');await check(one,at);await labels(8,'Oak');
      await k.press('Meta+ArrowRight');await k.press('Delete');
      await check(two,at+4);await labels(8,'Fir');
      await k.press('Meta+z');await check(one,at+4);await labels(8,'Oak');
      await k.insertText('🌲');await check(one.replace('Pine','Pine🌲'),at+6);await labels(8,'Oak');
      await k.press('Meta+z');await check(one,at+4);await labels(8,'Oak');
      await p.evaluate(()=>draw(state.text.indexOf('Oak')+3));
      await k.insertText('🌿');await labels(8,'Oak🌿');
      await check(one.replace('Oak','Oak🌿'),at+14);
      await k.press('Meta+z');await labels(8,'Oak');
      await open(one,at,mode);await labels(b,'Oak');
    }
  }
});
console.log('Mac ordered list origins survive joins, edits, history and source toggles without rewriting original digits');
