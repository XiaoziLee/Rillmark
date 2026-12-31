import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q);
  for(const mode of ['ordinary','dense','disk']){
    for(const [left,right,body,tail,key,insert] of [
      ['$$','$$','\\frac','','{','{}'],
      ['\\[','\\]','\\','','{','{}'],
      ['~~~math','~~~','  f','+x','(','('],
      ['~~~js','~~~','f',', 1','[','['],
      ['~~~js','~~~','f',';','(','()'],
      ['$$','$$','x','🌱','[','['],
    ]){
      const before='\ufeffNorth🍋\r\n\r\n'+left+'\r\n'+body,after=tail+'\n'+right+'\r\n\r\nSouth';
      const at=before.replaceAll('\r','').length-1,source=before+after;
      const check=await open(source,at,mode);
      await k.type(key);await check(before+insert+after,at+1);
      await k.press('Meta+z');await check(source,at);
      await k.press('Meta+Shift+z');await check(before+insert+after,at+1);
    }
    for(const [left,right,body,key] of [
      ['$$','$$','\\{y\\','}'],['~~~js','~~~','f(n',')'],['\\[','\\]','x',']']
    ]){
      const before=left+'\nx🌱'+body,after='z\n'+right,at=before.length,source=before+key+after;
      const check=await open(source,at,mode);
      await k.type(key);await check(source,at+1);
      await k.insertText('Q');await check(before+key+'Q'+after,at+2);
      await k.press('Meta+z');await check(source,at+1);
    }
  }
  let check=await open('$$x$$',3,'ordinary');
  await k.type('(');await check('$$x()$$',4);
  await k.type('a)');await check('$$x(a)$$',6);
  check=await open('$$\nx}\n$$',4,'ordinary');
  assert.ok(await f.evaluate(el=>el.dispatchEvent(new InputEvent('beforeinput',
    {bubbles:true,cancelable:true,isComposing:true,inputType:'insertText',data:'}'}))));
  await check('$$\nx}\n$$',4);
  await p.evaluate(()=>pairSettings.bracket=false);
  await k.type('}');await check('$$\nx}}\n$$',5);
  await p.evaluate(()=>pairSettings.bracket=true);
  check=await open('$$\na+b\n$$',6,'ordinary');
  await k.press('Shift+ArrowLeft');await k.type('{');
  await check('$$\na+{b}\n$$',6,7,'backward');
  await k.press('Meta+z');await check('$$\na+b\n$$',5,6,'backward');
  await k.press('Meta+/');await f.evaluate(el=>el.setSelectionRange(4,4));
  await k.type('(');await check('$$\na()+b\n$$',5);
});
console.log('Mac math and code bracket insertion respects existing tokens, escaped closers, IME and prose settings');
