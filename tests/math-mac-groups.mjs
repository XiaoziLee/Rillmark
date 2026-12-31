import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q);
  for(const mode of ['ordinary','dense','disk']){
    for(const [l,r,body,closing,key,insert] of [
      ['$$','$$','  \\frac{','}{2}','Enter','\r\n  |\r\n  '],
      ['\\[','\\]','\\sqrt[',']{x}','Enter','\r\n|\r\n'],
      ['~~~math','~~~','  x_{','}+1','Enter','\r\n  |\r\n  '],
      ['$$','$$','  \\frac{','}{2}','Shift+Enter','\r\n|'],
      ['$$','$$','  f(',')','Enter','\r\n  |']
    ]){
      const before='\ufeffNorth🌱\r\n\r\n'+l+'\r\n'+body,after=closing+'\n'+r+'\r\n\r\nSouth';
      const at=before.replaceAll('\r','').length-1,source=before+after;
      const check=await open(source,at,mode);
      const [a,b]=insert.split('|'),next=at+a.replaceAll('\r','').length;
      await k.press(key);
      await check(before+a+b+after,next);
      await k.insertText('3');
      await check(before+a+'3'+b+after,next+1);
      assert.equal(await q('.equation-preview math').count(),1);
      await k.press('Meta+z');await check(before+a+b+after,next);
      await k.press('Meta+z');await check(source,at);
      await k.press('Meta+Shift+z');await check(before+a+b+after,next);
    }
  }
  const check=await open('$$\nx{a}y\n$$',6,'ordinary');
  await k.press('Shift+ArrowLeft');await k.press('Enter');
  await check('$$\nx{\n}y\n$$',6);
  await k.press('Meta+z');await check('$$\nx{a}y\n$$',5,6,'backward');
  await k.press('Meta+/');
  await f.evaluate(el=>el.setSelectionRange(5,6));
  await k.press('Backspace');await k.press('Enter');
  await check('$$\nx{\n}y\n$$',6);
});
console.log('Return opens empty TeX groups around a single caret, preserving indentation, selection and source breaks');
