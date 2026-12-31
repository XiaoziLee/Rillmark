import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';
import {pasteText} from './helpers/mac-paste.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q);
  for(const mode of ['ordinary','dense','disk']){
    for(const [prefix,clip,added] of [
      ['> ','甲\n乙','甲\r\n> 乙'],
      ['> ','甲\r\n\r乙🌿','甲\r\n>\r\n> 乙🌿'],
      ['> > ','\n甲\n\n乙\n','甲\r\n> >\r\n> > 乙'],
      ['> ','> 风\n> 雨','> 风\r\n> > 雨']
    ]){
      const left='\ufeffBefore\r\n\r\n'+prefix+'Left🌱',right='Right\n> End\r\n\r\nAfter';
      const text=left+'海'+right,want=left+added+right;
      const a=left.length-3,at=a+added.replaceAll('\r','').length;
      const check=await open(text,a+1,mode);
      await k.press('Shift+ArrowLeft');
      await check(text,a,a+1,'backward');
      assert.ok(await pasteText(p,clip));
      await check(want,at);
      assert.ok(await q('.mac-structured blockquote').count()>=1);
      await k.insertText('①');await check(want.replace('Right','①Right'),at+1);
      await k.press('Meta+z');await check(want,at);
      await k.press('Meta+z');await check(text,a,a+1,'backward');
      await k.press('Meta+Shift+z');await check(want,at);
    }
  }
  const check=await open('',0,'ordinary');
  await k.type('> ');
  assert.ok(await pasteText(p,'甲\n\n乙'));
  await check('> 甲\n>\n> 乙',9);
  await k.press('Meta+z');await check('> ',2);
},{width:830,height:760});
console.log('Mac paste continues visible quote levels and preserves the underlying text, selection and line endings');
