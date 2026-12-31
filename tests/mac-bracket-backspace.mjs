import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q);
  for(const mode of ['ordinary','dense','disk']){
    for(const [left,right,l,r] of [
      ['$$','$$','\\frac{','}{2}'],['\\[','\\]','\\{','}z'],
      ['~~~math','~~~','\\sqrt[',']{3}'],['~~~js','~~~','f((', '))'],
      ['~~~js','~~~','const a = [','];']
    ]){
      const before='\ufeffNorth\r\n\r\n'+left+'\r\n🌱'+l,after=r+'\n'+right+'\r\n\r\nSouth';
      const at=before.replaceAll('\r','').length-1,source=before+after;
      const check=await open(source,at,mode);
      const result=before.slice(0,-1)+after.slice(1);
      await k.press('Backspace');await check(result,at-1);
      await k.press('Meta+z');await check(source,at);
      await k.press('Meta+Shift+z');await check(result,at-1);
    }
  }
  for(const [body,key,expected,at] of [
    ['x{}','Delete','x{',5],['x{]','Backspace','x]',4],
    ['x{ }','Backspace','x }',4],['x\\}','Backspace','x}',4]
  ]){
    const check=await open('$$\n'+body+'\n$$',5,'ordinary');
    await k.press(key);await check('$$\n'+expected+'\n$$',at);
  }
  const source='$$\nx{}\n$$';
  let check=await open(source,5,'ordinary');
  assert.ok(await f.evaluate(el=>el.dispatchEvent(new InputEvent('beforeinput',
    {bubbles:true,cancelable:true,isComposing:true,inputType:'deleteContentBackward'}))));
  await check(source,5);
  await k.press('Shift+ArrowLeft');await k.press('Backspace');await check('$$\nx}\n$$',4);
  check=await open(source,5,'ordinary');
  await p.evaluate(()=>pairSettings.bracket=false);
  await k.press('Backspace');await check('$$\nx}\n$$',4);
  await p.evaluate(()=>pairSettings.bracket=true);
  check=await open('x{}y',2,'ordinary');
  await k.press('Backspace');await check('x}y',1);
  check=await open('~~~js\nf\n~~~',7,'ordinary');
  await k.type('(');await check('~~~js\nf()\n~~~',8);
  await k.press('Backspace');await check('~~~js\nf\n~~~',7);
  await k.press('Meta+z');await check('~~~js\nf()\n~~~',8);
});
console.log('Mac Backspace deletes only adjacent empty math and code groups, including reloaded and escaped pairs');
