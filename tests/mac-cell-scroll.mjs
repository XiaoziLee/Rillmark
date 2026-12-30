import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const cell=q('#paper textarea.mac-grid-lines:focus');
  const lines=Array.from({length:17},(_,i)=>'Line '+(i+1));
  const start=lines.slice(0,14).join('\n').length+1;
  const expect=async(row,at)=>{
    await cell.waitFor();
    const result=await cell.evaluate((el,row)=>{
      const style=getComputedStyle(el),line=parseFloat(style.lineHeight);
      const y=parseFloat(style.paddingTop)+row*line-el.scrollTop;
      return [el.selectionStart,el.selectionEnd,el.scrollHeight>el.clientHeight,
        y>=-1&&y+line<=el.clientHeight+1,el.rows];
    },row);
    assert.deepEqual(result,[at,at,true,true,12]);
  };
  for(const split of [false,true]){
    const source=(split?'Memo.\n\n'.repeat(4100):'')+'| a | b |\r\n| --- | --- |\n'+
      (split?'| 1 | old |\n'.repeat(620):'')+'| 2 | '+lines.join('<br>')+' |\r\n';
    await p.evaluate(text=>loadFile({name:'Rows.md',text}),source);
    await k.press('Meta+End');
    const last=lines.join('\n').length;
    await expect(16,last);
    await k.press('Shift+Enter');await expect(17,last+1);
    await k.insertText('🌙');await expect(17,last+3);
    await k.press('Meta+z');await expect(17,last+1);
    await k.press('Meta+z');await expect(16,last);
    await cell.evaluate((el,n)=>el.setSelectionRange(n,n),start);
    await k.press('Shift+Enter');await expect(15,start+1);
    await k.press('Meta+z');await expect(14,start);
    assert.ok(await p.evaluate(text=>!dirty&&serialized()===text,source));
    await k.press('ArrowUp');assert.equal(await cell.evaluate(el=>el.value.slice(0,el.selectionStart).split('\n').length),14);
    await k.press('Shift+Tab');
    await k.press('ArrowRight'); // collapse the selected number
    await k.press('ArrowRight'); // enter the next cell at the first line
    await expect(0,0);
  }
});
console.log('The caret stays visible in 17-line Mac cells on entry, line break, undo and direction reversal');
