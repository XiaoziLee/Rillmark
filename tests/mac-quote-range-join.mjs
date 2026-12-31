import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';
import {startPreedit} from './helpers/preedit.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q);
  const ime=await startPreedit(p);
  for(const mode of ['ordinary','dense','disk'])for(const [prefix,back,skip,action,word] of [
    ['',false,0,'Backspace',''],['### ',false,2,'type','🌿'],['',true,0,'Delete',''],
    ['',true,2,'ime','河边'],['',false,0,'html','**water**']
  ]){
    const left='\ufeff'+prefix+'Opening',tail='South bank\r\n\r\n- [x] Task one\n- [ ] Task two\r\n\r\nEnd';
    const text=left+'\r\n\r\n> North **bank**\n> moss\r\n>\n> '+tail;
    const a=left.length-1,b=a+4+skip,at=a+word.length;
    const want=left+word+'North'.slice(skip)+' **bank**\nmoss\r\n\n> '+tail;
    const check=await open(text,back?b:a,mode);
    for(let j=0;j<=skip;j++)await k.press(back?'Shift+ArrowLeft':'Shift+ArrowRight');
    const selected=()=>check(text,a,b,back?'backward':'forward');
    await selected();
    if(action==='type')await k.insertText(word);
    else if(action==='ime'){
      await ime.compose('he');await ime.compose('hebian');
      assert.ok(await p.evaluate(()=>composing&&!dirty&&!pageEdits.size));
      await ime.commit(word);
    }else if(action==='html'){
      assert.ok(await p.evaluate(()=>{
        const data=new DataTransfer();
        data.setData('text/html','<strong>water</strong>');
        data.setData('text/plain','water');
        return !active.field.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
      }));
    }else await k.press(action);
    await check(want,at);
    await k.press('Meta+z');await selected();
    assert.ok(await q('.mac-structured blockquote .mac-quote-line').count()>=2);
    await k.press('Meta+Shift+z');await check(want,at);
    await k.insertText('湖');await check(want.replace('Opening'+word,'Opening'+word+'湖'),at+1);
    await k.press('Meta+z');await check(want,at);
  }
},{width:830,height:760});
console.log('Selecting across a quote boundary moves only its first paragraph into prose and preserves the rest through IME and undo');
