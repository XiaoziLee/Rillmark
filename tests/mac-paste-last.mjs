import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';
import {pasteText} from './helpers/mac-paste.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q);
  const left='\ufeffBefore\r\n\r\n',right='\n\nAfter',text=left+'Replace'+right;
  const a=8,b=a+7;
  for(const mode of ['ordinary','dense','disk']){
    for(const [body,extent,cell] of [
      ['$$\n\\frac{a}{b}\n$$','\\frac{a}{b}'],
      ['~~~js\nconsole.log(9)\n~~~\n','console.log(9)'],
      ['| A | B |\n| --- | --- |\n| 甲 | 乙🌱 |','乙🌱',true],
      ['| A | B |\n| --- | --- |\n| 甲 | 乙🌱 |\n','乙🌱',true],
    ]){
      const clip='### Test\n\n'+body,at=a+clip.lastIndexOf(extent)+extent.length;
      const expected=left+clip.replaceAll('\n','\r\n')+right;
      const position=(add='')=>cell?{row:1,col:1,value:extent+add,
        selection:Array(2).fill(extent.length+add.length)}:at+add.length;
      const check=await open(text,b,mode);
      await f.evaluate(el=>el.setSelectionRange(0,7,'backward'));
      await check(text,a,b,'backward');
      assert.ok(await pasteText(p,clip));
      await check(expected,position());
      if(body.startsWith('$$'))assert.ok(await q('#paper math mfrac').count()>0);
      await k.insertText('①');
      await check(expected.replace(extent,()=>extent+'①'),position('①'));
      await k.press('Meta+z');await check(expected,position());
      await k.press('Meta+z');await check(text,a,b,'backward');
      await k.press('Meta+Shift+z');await check(expected,position());
      await k.insertText('末');
      await check(expected.replace(extent,()=>extent+'末'),position('末'));
    }
  }
  // The stored visual edge must have no effect when replaying in source.
  const check=await open(text,b,'ordinary');
  const clip='Test\n\n$$\nx^2\n$$';
  assert.ok(await pasteText(p,clip));
  await k.press('Meta+z');await check(text,b);
  await k.press('Meta+/');await k.press('Meta+Shift+z');
  await check(left+'Replace'+clip.replaceAll('\n','\r\n')+right,b+clip.length);
},{width:830,height:760});
console.log('Mac paste and redo enter the last table cell, formula body or code line without touching closing delimiters');
