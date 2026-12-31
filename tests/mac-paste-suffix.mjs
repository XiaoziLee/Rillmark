import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';
import {pasteText} from './helpers/mac-paste.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q);
  const left='\ufeffBefore\r\n\r\nLeft🌿',right='Right\n\nAfter',text=left+right;
  const a=left.length-3;
  for(const mode of ['ordinary','dense','disk']){
    for(const [body,selector] of [
      ['| A | B |\n| --- | --- |\n| 甲 | 乙 |','table tbody tr td:last-child'],
      ['$$\n\\frac{1}{2}\n$$\n','math mfrac'],
      ['~~~js\nconsole.log(9)\n~~~','pre code']
    ]){
      const clip='### Test\n\n'+body;
      const added=clip.trimEnd()+'\n\n',at=a+added.length;
      const want=left+added.replaceAll('\n','\r\n')+right;
      const check=await open(text,a,mode);
      assert.ok(await pasteText(p,clip));
      await check(want,at);
      assert.equal(await f.inputValue(),'Right');
      const final=q('#paper '+selector);
      assert.ok(await final.count()>=1);
      if(body.startsWith('|'))assert.equal((await final.first().textContent()).trim(),'乙');
      await k.insertText('①');await check(want.replace('Right','①Right'),at+1);
      await k.press('Meta+z');await check(want,at);
      await k.press('Meta+z');await check(text,a);
      await k.press('Meta+Shift+z');await check(want,at);
    }
  }
  const openFence='### Test\n\n~~~js\nconsole.log(9)';
  const check=await open(text,a,'ordinary');
  assert.ok(await pasteText(p,openFence));
  await check(left+openFence.replaceAll('\n','\r\n')+right,a+openFence.length);
},{width:830,height:760});
console.log('Mac paste keeps an existing suffix visible after a complete formula, code fence or table');
