import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';
import {pasteText} from './helpers/mac-paste.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q);
  const sample='### River\n\n> A **quiet** bank.\n\n- [ ] North\n- [x] South\n\n8. Pine\n9. Oak';
  const check=await open('',0,'ordinary');
  assert.ok(await pasteText(p,sample));
  await check(sample,sample.length);
  assert.equal(await q('#paper h3').textContent(),'River');
  assert.equal(await q('#paper blockquote strong').textContent(),'quiet');
  assert.deepEqual(await q('#paper ul input').evaluateAll(list=>list.map(el=>el.checked)),[false,true]);
  assert.equal(await q('#paper ol').getAttribute('start'),'8');
  assert.equal(await f.inputValue(),'8. Pine\n9. Oak');
  await k.press('Meta+z');await check('',0);
  await k.press('Meta+Shift+z');await check(sample,sample.length);

  for(const mode of ['ordinary','dense','disk']){
    for(const [prefix,clip] of [['','### 桥边\r\n\r\n> 风停了\r\r河面 **明亮**'],['### ','甲\n\n乙🌱']]){
      const left='\ufeffBefore\r\n\r\n'+prefix+'Left',right='Right\n\nAfter';
      const text=left+'删🌊'+right;
      const a=left.length-3,b=a+3,body=clip.replace(/\r\n?/g,'\n'),at=a+body.length;
      const want=left+body.replaceAll('\n','\r\n')+right;
      const verify=await open(text,b,mode);
      await f.evaluate((el,n)=>el.setSelectionRange(el.selectionStart-n,el.selectionStart,'backward'),b-a);
      await verify(text,a,b,'backward');
      assert.ok(await pasteText(p,clip));
      await verify(want,at);
      assert.equal(await f.inputValue(),body.split('\n').at(-1)+'Right');
      if(prefix)assert.equal(await q('#paper h3').textContent(),'Left甲');
      else{
        assert.equal(await q('#paper h3').count(),0);
        assert.equal((await q('#paper blockquote').textContent()).trim(),'风停了');
      }
      await k.insertText('①');await verify(want.replace('Right','①Right'),at+1);
      await k.press('Meta+z');await verify(want,at);
      await k.press('Meta+z');await verify(text,a,b,'backward');
      await k.press('Meta+Shift+z');await verify(want,at);
    }
  }
  const keep=await open('~~~md\nliteral\n~~~',9,'ordinary');
  assert.equal(await pasteText(p,sample),false);
  await keep('~~~md\nliteral\n~~~',9);
  await k.press('Meta+/');assert.equal(await pasteText(p,sample),false);
  await open('Plain',5,'ordinary');
  assert.equal(await pasteText(p,'single'),false);
  await f.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'v',metaKey:true,shiftKey:true,bubbles:true})));
  assert.equal(await pasteText(p,sample),false);
},{width:830,height:760});
console.log('Mac multiline paste renders blocks at once, keeps the suffix and undoes independently of the next keystroke');
