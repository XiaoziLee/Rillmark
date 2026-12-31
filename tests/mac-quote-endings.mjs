import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q);
  for(const mode of ['ordinary','dense','disk'])for(const [gap,soft] of [['\r\n\r\n','\n'],['\n\n','\r\n']]){
    const left='\ufeffOpening',end='\r\n\n> South bank\r\n\r\nEnd';
    const text=left+gap+'> 北岸 **bank**'+soft+'> 苔🌿\r\n>\n> South bank\r\n\r\nEnd';
    const joined=left+'北岸 **bank**'+soft+'苔🌿'+end;
    const check=await open(text,7,mode);
    await k.press('Delete');await check(joined,7);
    await k.press('Meta+z');await check(text,7);
    await k.press('Meta+Shift+z');await check(joined,7);
    await k.insertText('🌙');await check(joined.replace('北岸','🌙北岸'),9);
    await k.press('Meta+z');await check(joined,7);
    assert.ok(await p.evaluate(()=>!lineEndings.joining));
  }
});
console.log('Quoted soft lines keep their own LF or CRLF after a forward join, new typing, undo and redo');
