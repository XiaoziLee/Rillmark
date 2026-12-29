import assert from 'node:assert/strict';

// Hold the first write's reply while the keyboard saves a second version,
// then adds text not covered by that second keystroke.
export async function macRepeat(exercise){
  const short='\ufeff山\r\n\r\n'+'晚风\n\n松林\r'.repeat(77);
  const at=s=>short.replace('山','山'+s);
  await exercise(short,async({p,key,edit,open,save,check,disk})=>{
    await edit(0,'山','山月');
    await save('save',async()=>{
      await disk(at('月'));
      await key.insertText('明');await key.press('Meta+s');
      await key.insertText('🌙');await check(short,at('月明🌙'));
      await disk(at('月'));
    });
    await disk(at('月明'));await check(at('月明'),at('月明🌙'));
    await key.press('Meta+z');await check(at('月明'),at('月明'));
    assert.equal(await p.evaluate(()=>active.field.value),'山月明');
    await key.press('Meta+Shift+z');await check(at('月明'),at('月明🌙'));
    await save('save');await disk(at('月明🌙'));
    await open();await check(at('月明🌙'),at('月明🌙'));
    console.log('Repeated short saves retained BOM and mixed newlines. Reopened',Buffer.byteLength(at('月明🌙')),'bytes.');
  });
  const {source}=await import('./mac-tail.mjs');
  for(const rollback of [false,true])await exercise(source,async({p,key,edit,open,save,history,check,disk})=>{
    // The first write spills the first page and moves the end of the
    // document. Neither the second write nor the draft may use old offsets.
    const padding='前'.repeat(1024);
    const first=source.replace('山路 0 ',padding+' ');
    const version=s=>first.replace('尾声🌙','尾声🌙'+s);
    await edit(0,'山路 0 ',padding+' ');
    await save('liveSavePages',async()=>{
      await disk(source);
      await edit(52,'尾声🌙','尾声🌙明');
      await key.press('Meta+s');
      await key.insertText('山');await p.evaluate(()=>runMenu('save'));
      await key.insertText('雨');
      if(rollback){
        await history();await history();await history();
        await check(source,first);
      }else await check(source,version('明山雨'));
      await disk(source);
    });
    const selected=version('明山'),latest=rollback?first:version('明山雨');
    await disk(selected);await check(selected,latest);
    await history();await check(selected,selected);
    await history();await check(selected,first);
    await history(true);await check(selected,selected);
    await history(true);await check(selected,latest);
    await save('finishLiveSave');await disk(latest);
    await open();await check(latest,latest);
    console.log('Repeated save after repagination, rollback',rollback,'and reopen verified',Buffer.byteLength(latest),'bytes.');
  });
  for(const rows of [0,8,15500]){
    const line='| 重复 | 月🌙\\|光 |';
    const manuscript=rows?source+'| 日期 | 事件 |\r\n| --- | ---: |\r\n'+(line+'\r\n').repeat(rows)+line:source+'$$\r\nx^2\r\n$$';
    const at=s=>manuscript.slice(0,rows?-2:-4)+s+manuscript.slice(rows?-2:-4);
    const glyph=rows?'夜':'3';
    const first=at(rows?'末':'+'),middle=at(rows?'末\\|春':'+5'),final=at(rows?'末\\|春夜':'+53');
    await exercise(manuscript,async({p,key,save,check,disk,open})=>{
      await key.press('Meta+ArrowDown');
      await p.waitForFunction(rows=>!flow.reading&&!pageBusy&&!paper.hasAttribute('data-context-pending')&&
        (rows?document.activeElement?.value==='月🌙|光':active?.block?.kind==='math'),rows);
      await key.insertText(rows?'末':'+');
      await save('finishLiveSave',async()=>{
        await disk(first);
        assert.equal(await p.evaluate(()=>document.activeElement.id),'mac-save-input');
        await key.insertText(rows?'|春':'5');
        await p.evaluate(()=>runMenu('save'));
        await key.insertText(glyph);
      });
      await disk(middle);await check(middle,final);
      await key.press('Meta+z');await p.waitForFunction(()=>!flow.reading&&!dirty);
      await check(middle,middle);
      await key.press('Meta+Shift+z');await p.waitForFunction(()=>!flow.reading&&dirty);
      await check(middle,final);
      await save('liveSavePages');await disk(final);
      await open();await check(final,final);
      console.log('Held final reply,',rows||'formula','and reopen verified',Buffer.byteLength(final),'bytes.');
    });
  }
  const multi=('abcdefgh'.repeat(8)+'\r\n').repeat(45000);
  await exercise(multi,async({p,key,save,check,disk,open})=>{
    await p.evaluate(()=>flow.jump({page:0,offset:0}));
    await key.insertText('字');
    await p.evaluate(()=>streamSelection.select({page:2,offset:6},{page:0,offset:4}));
    await p.waitForFunction(()=>streamSelection.current?.data);
    const at=value=>'字abc'+value+multi.slice(2*65536+7);
    await save('finishLiveSave',async()=>{
      await disk('字'+multi);
      await key.insertText('山');await key.press('Meta+s');await key.insertText('路');
    });
    await disk(at('山'));await check(at('山'),at('山路'));
    await save('liveSavePages');await disk(at('山路'));
    await open();await check(at('山路'),at('山路'));
    console.log('Held final reply on backward 3-page selection verified',Buffer.byteLength(at('山路')),'bytes.');
  });
}
