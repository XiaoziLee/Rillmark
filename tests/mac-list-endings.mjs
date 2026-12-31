import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q);
  for(const mode of ['ordinary','dense','disk']){
    for(const [first,other] of [['\r\n','\n'],['\n','\r\n']]){
      const left='\ufeff8. 甲🌊',tail=first+'12. 丁\r\n\r\nEnd';
      const text=left+first+'9. 乙'+other+'10. 丙'+first+'11. 丁\r\n\r\nEnd';
      for(const at of [6,11]){
        const check=await open(text,at,mode);
        const body=at===6?'9. '+first+'10. 乙'+other+'11. 丙':'9. 乙'+first+'10. '+other+'11. 丙';
        const expected=left+first+body+tail;
        const pos=at+(at===6?4:5);
        await k.press('Enter');await check(expected,pos);
        await k.press('Meta+z');await check(text,at);
        await k.press('Meta+Shift+z');await check(expected,pos);
        assert.ok(await p.evaluate(()=>lineEndings.insertAt==null));
      }
    }
  }
});
console.log('Renumbering on Mac Return inserts one separator and preserves each surviving LF or CRLF');
