import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q);
  for(const mode of ['ordinary','dense','disk']){
    for(const [lang,left,right,key,insert,tail=right] of [
      ['js','function f() {','}','Enter','\r\n  |\r\n'],
      ['javascript','  let x = [','];','Enter','\r\n    |\r\n  '],
      ['ts','  f(',')','Enter','\r\n  |'],
      ['js','  return f(','a)','Enter','\r\n    |'],
      ['js','  const a = {','  };','Enter','\r\n  |','};'],
      ['js','  const a = {','}','Shift+Enter','\r\n|'],
      ['js','  // {','}','Enter','\r\n  |'],
      ['rust','fn f() {','}','Enter','\r\n    |\r\n']
    ]){
      const lead='\ufeffNorth🌱\r\n\r\n~~~'+lang+'\r\n'+left,end='\n~~~\r\n\r\nSouth';
      const at=lead.replaceAll('\r','').length-1,source=lead+right+end;
      const check=await open(source,at,mode);
      const [a,b]=insert.split('|'),pos=at+a.replaceAll('\r','').length;
      const result=lead+a+b+tail+end;
      await k.press(key);await check(result,pos);
      await k.insertText('Z');await check(lead+a+'Z'+b+tail+end,pos+1);
      assert.ok(await q('.mac-code-layer').isVisible());
      await k.press('Meta+z');await check(result,pos);
      await k.press('Meta+z');await check(source,at);
      await k.press('Meta+Shift+z');await check(result,pos);
    }
  }
  const source='~~~js\n  f(1)\n~~~',check=await open(source,11,'ordinary');
  await k.press('Shift+ArrowLeft');await k.press('Enter');
  await check('~~~js\n  f(\n  )\n~~~',13);
  await k.press('Meta+z');await check(source,10,11,'backward');
});
console.log('Mac script Return opens empty arrays and objects but splits calls, selections and comments once');
