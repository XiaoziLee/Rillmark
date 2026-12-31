import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q);
  for(const mode of ['ordinary','dense','disk']){
    for(const [first,second] of [[9,10],[1,1]]){
      const end='\r\n\nEnd',before='> Entry',base=before+'Pine\r\n\r\n';
      const list=first+'. Oak🌿\n'+second+'. Fir'+end;
      const original='\ufeff'+before+'\r\n\r\n8. Pine\r\n'+list;
      const merged='\ufeff'+base+list;
      const expected='\ufeff'+base+'8. Oak🌿\r\n9. \n10. Fir'+end;
      const check=await open(original,before.length,mode);
      await k.press('Delete');await check(merged,before.length);
      const a=base.replaceAll('\r','').length+8;
      await p.evaluate(a=>draw(a),a);
      await k.press('Enter');await check(expected,a+4);
      await k.insertText('Birch');await check(expected.replace('9. \n','9. Birch\n'),a+9);
      await k.press('Meta+z');await check(expected,a+4);
      await k.press('Meta+z');await check(merged,a);
      assert.equal(await p.evaluate(()=>active.node.querySelector('ol').start),8);
      await k.press('Meta+Shift+z');await check(expected,a+4);
    }
    const n=mode==='ordinary'?185:1100,which=n-53;
    const items=Array.from({length:n},(_,i)=>'tree🌱'+i);
    const tail=items.map(x=>'1. '+x).join('\n')+'\n\nEnd';
    const original='Entry\n\n98. Pine\n'+tail,merged='EntryPine\n\n'+tail;
    const check=await open(original,5,mode);
    await k.press('Delete');await check(merged,5);
    const at=merged.indexOf('1. '+items[which]+'\n')+3+items[which].length;
    await p.evaluate(at=>draw(at),at);
    const visible=()=>p.evaluate(()=>{
      const li=active.node.querySelector('.inline-caret')?.closest('li');
      return li&&li.parentElement.start+Array.from(li.parentElement.children).indexOf(li);
    });
    assert.equal(await visible(),98+which);
    items.splice(which+1,0,'');
    const expected='EntryPine\n\n'+items.map((item,i)=>(98+i)+'. '+item).join('\n')+'\n\nEnd';
    const to=expected.indexOf('. \n')+2;
    await k.press('Enter');await check(expected,to);
    await k.press('Meta+z');await check(merged,at);assert.equal(await visible(),98+which);
    await k.press('Meta+Shift+z');await check(expected,to);
  }
});
console.log('Mac Return commits the displayed list origin once, including later split sections, and undo restores literal numbers');
