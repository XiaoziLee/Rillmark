import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';
import {pasteText} from './helpers/mac-paste.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q);
  for(const mode of ['ordinary','dense','disk']){
    for(const [input,clip,target] of [
      ['- 左|右\n- 终','- 甲\n- 乙','- 左甲\r\n- 乙右|\n- 终'],
      ['8. 左|右🌱\n9. 终','1. 甲\n2. 乙','8. 左甲\r\n2. 乙右🌱|\n10. 终'],
      ['8. 左🌱|右\n9. 终','甲\r乙','8. 左🌱甲\r\n   乙\r\n9. |右\n10. 终'],
      ['- 左|右\n- 终','甲\n\n乙','- 左甲\r\n\r\n  乙|\r\n- 右\n- 终'],
      ['- [x] 左|右\n- [ ] 终','甲\n乙','- [x] 左甲\r\n  乙\r\n- [x] |右\n- [ ] 终'],
      ['- [x] 左|\n- [ ] 终','甲\n乙','- [x] 左\r\n- 甲\r\n  乙|\n- [ ] 终'],
      ['9. 左|\n10. 终','甲\r\n乙🌱','9. 左\r\n10. 甲\r\n    乙🌱|\n11. 终'],
      ['8. 左|右\n9. 终','甲\n\n乙','8. 左甲\r\n\r\n   乙|\r\n9. 右\n10. 终'],
    ]){
      const wrap=s=>'\ufeffBefore\r\n\r\n'+s+'\r\n\r\nAfter';
      const pos=s=>wrap(s).replaceAll('\r','').indexOf('|')-1;
      const text=wrap(input.replace('|','')),want=wrap(target.replace('|',''));
      const at=pos(input),to=pos(target);
      const check=await open(text,at,mode);
      assert.ok(await pasteText(p,clip));
      await check(want,to);
      assert.ok(await p.evaluate(()=>active.node.querySelector('.mac-structured li')&&lineEndings.insertAt==null));
      await k.insertText('①');await check(wrap(target.replace('|','①')),to+1);
      await k.press('Meta+z');await check(want,to);
      await k.press('Meta+z');await check(text,at);
      await k.press('Meta+Shift+z');await check(want,to);
    }
    // The selection is at the end of one rendered section. The next
    // sibling and the rest of the sequence must still receive their new ordinals.
    const list=Array.from({length:185},(_,i)=>(i+1)+'. Leaf'+i+'🌊');
    const source=list.join('\n')+'\n\nEnd';
    const at=source.indexOf('Leaf63')+4;
    const verify=await open(source,at+2,mode);
    await k.press('Shift+ArrowLeft');await k.press('Shift+ArrowLeft');
    await verify(source,at,at+2,'backward');
    assert.ok(await pasteText(p,'甲\n乙'));
    const items=list.map((s,i)=>i>63?s.replace(/^\d+/,i+2):s);
    items[63]='64. Leaf甲\n    乙\n65. 🌊';
    const expected=items.join('\n')+'\n\nEnd',pos=expected.indexOf('65. 🌊')+4;
    await verify(expected,pos);
    await k.press('Meta+z');await verify(source,at,at+2,'backward');
    await k.press('Meta+Shift+z');await verify(expected,pos);
  }
  const check=await open('',0,'ordinary');
  await k.type('- LeftRight');
  for(let i=0;i<5;i++)await k.press('ArrowLeft');
  assert.ok(await pasteText(p,'甲\n乙'));
  const text='- Left甲\n  乙\n- Right';
  await check(text,text.indexOf('Right'));
},{width:830,height:760});
console.log('Mac multiline paste honors task state, suffix, visible caret and mixed endings across a list split');
