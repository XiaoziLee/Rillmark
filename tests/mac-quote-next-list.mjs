import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q);
  for(const mode of ['ordinary','dense','disk']){
    const left='> First\r\n>\n> 岸🌿',at=left.replaceAll('\r','').length;
    for(const [source,result,before] of [
      ['- [x] **灯**\n- [ ] 雾','**灯**\r\n\n- [ ] 雾',false],
      ['8. North\r\n9. South\n10. East','North\r\n\r\n9. South\n10. East',true],
      ['* 甲\n\r\n* 乙','甲\n\r\n* 乙',false],
      ['+ 单独一项','单独一项',true],
    ]){
      const tail='\n\r\nEnd',text='\ufeff'+left+'\n\r\n'+source+tail,joined='\ufeff'+left+result+tail;
      const check=await open(text,at,mode);
      if(before)assert.equal(await f.evaluate(el=>el.dispatchEvent(new InputEvent('beforeinput',
        {bubbles:true,cancelable:true,inputType:'deleteContentForward'}))),false);
      else await k.press('Delete');
      await check(joined,at);
      await k.press('Meta+z');await check(text,at);
      await k.press('Meta+Shift+z');await check(joined,at);
      await k.insertText('月');await check('\ufeff'+left+'月'+result+tail,at+1);
      await k.press('Meta+z');await check(joined,at);
    }
  }
  for(const [left,list] of [['> 岸','- 枝\n  - 叶'],['> 岸','- 树\n  影'],['> > 岸','- 树'],
    ['> ### 岸','- 树'],['> - 岸','- 树'],['> [!NOTE]\n> 岸','- 树']]){
    const text=left+'\n\n'+list;
    const check=await open(text,left.length,'ordinary');
    await k.press('Delete');await check(text,left.length);
  }
  const left='> 岸\n'.repeat(158)+'> 末',tail='- [ ] 灯\n'.repeat(190)+'- 尾';
  const check=await open(left+'\n\n- [x] 星\n'+tail,left.length,'ordinary');
  await k.press('Delete');await check(left+'星\n\n'+tail,left.length);
  await k.press('Meta+z');await check(left+'\n\n- [x] 星\n'+tail,left.length);
});
console.log('Delete from a quote pulls only one flat item and leaves the remaining source numbers, tasks and endings intact');
