import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q);
  for(const mode of ['ordinary','dense','disk']){
    for(const [a,b] of [['$','$'],['\\(','\\)']]){
      const left='\ufeffNorth\r\n\r\n🌊 **潮汐** '+a+'y'+b+'、'+a,right=b+'，另有 '+a+'z'+b+'。\n\nSouth';
      const at=left.replaceAll('\r','').length-1;
      for(const [start,end] of [['x^{','}'],['f(',')'],['T[',']'],['x_{[',']}']]){
        const pos=at+start.length,source=left+start+end+right;
        const check=await open(source,pos,mode);
        await k.press('Backspace');
        const removed=left+start.slice(0,-1)+end.slice(1)+right;
        await check(removed,pos-1);
        await k.press('Meta+z');await check(source,pos);
        await k.press('Meta+Shift+z');await check(removed,pos-1);
      }
      const source=left+'f^{(n)}(x)'+right,pos=at+5;
      let check=await open(source,pos,mode);
      await k.type(')}');await check(source,pos+2);
      await k.type('+');await check(left+'f^{(n)}+(x)'+right,pos+3);
      await k.press('Meta+z');await check(source,pos+2);
      check=await open(left+'x^'+right,at+2,mode);
      await k.type('{');await check(left+'x^{}'+right,at+3);
      await k.type('3}');await check(left+'x^{3}'+right,at+5);
      assert.equal(await q('.inline-preview msup').count(),1);
      await k.press('Meta+z');await check(left+'x^{}'+right,at+3);
      await k.press('Meta+z');await check(left+'x^'+right,at+2);
      await k.press('Meta+Shift+z');await check(left+'x^{}'+right,at+3);
      check=await open(left+'a+b'+right,at+1,mode);
      await k.type('(');await check(left+'a(+b'+right,at+2);
    }
  }
  for(const [head,tail,key,expect] of [
    ['\\(x','\\)',')','\\(x)\\)'],
    ['\\(x\\',')',')','\\(x\\))'],
    ['$x\\','$', '{','$x\\{$'],
    ['\\(x\\{','}\\)','Backspace','\\(x\\}\\)'],
    ['$x^{a\\','}$','}','$x^{a\\}}$'],
    ['`$x(',')$`',')','`$x())$`'],
    ['Plain (',')',')','Plain ())']
  ]){
    const check=await open(head+tail,head.length,'ordinary');
    if(key==='Backspace')await k.press(key);else await k.type(key);
    await check(expect,head.length+(key==='Backspace'?-1:1));
  }
  const check=await open('$f(x)$',4,'ordinary');
  assert.ok(await f.evaluate(el=>el.dispatchEvent(new InputEvent('beforeinput',
    {bubbles:true,cancelable:true,isComposing:true,inputType:'insertText',data:')'}))));
  await check('$f(x)$',4);
  await p.evaluate(()=>pairSettings.bracket=false);
  await k.type(')');await check('$f(x))$',5);
});
console.log('Mac inline TeX groups respect delimiters, escapes, neighboring prose, IME and undo at three document scales');
