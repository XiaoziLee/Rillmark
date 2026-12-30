// RILLMARK_MAC_GRID_SEAMS_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
// Put a real 64 KiB Rust page boundary inside a repeated value, far
// from the original Markdown header. Validate the saved whole file.
import assert from 'node:assert/strict';

const page=24,at=page*65536,n=1471;
const row=(i,text='月🌙\\|光')=>'| '+i+' | '+text+' | $x^2$ |';
const header='| Index | Moon | Power |\r\n| --- | --- | --- |\r\n';
const table=Array.from({length:3200},(_,i)=>{
  const s=row(i);
  return s+' '.repeat(1022-Buffer.byteLength(s))+'\r\n';
}).join('')+'\r\n尾端🌊\n\r';

export async function macGridSeams(exercise){
  for(const [split,offset] of [
    ['escaped pipe',Buffer.byteLength('| '+n+' | 月🌙\\')],
    ['four-byte character',Buffer.byteLength('| '+n+' | 月')+2],
    ['CRLF',1023]
  ]){
    const pad=at-1024*n-offset-Buffer.byteLength('\ufeff\r\n\r\n'+header);
    const source='\ufeff'+'s'.repeat(pad)+'\r\n\r\n'+header+table;
    assert.equal(Buffer.byteLength(source.slice(0,source.indexOf(row(n))))+offset,at);
    await exercise(source,async({p,key,check,disk,open,save})=>{
      const cell=p.locator('.table-fragment [data-col]:focus');
      const go=async()=>{
        await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),page);
        await p.waitForFunction(()=>!flow.reading&&!paper.hasAttribute('data-context-pending'));
        await p.evaluate(n=>{
          const start=state.text.indexOf('| '+n+' |');
          if(start<0)throw Error('Missing target row');
          draw(start+2,start+2,{fragmentRow:start,col:1});
        },n);
        await cell.waitFor();
      };
      const expect=async(i,value='月🌙|光')=>{
        await p.waitForFunction(()=>!flow.reading&&!pageBusy&&active?.fragmentCell?.input===document.activeElement);
        assert.deepEqual(await cell.evaluate(el=>[el.closest('tr').cells[0].textContent,el.value]),[String(i),value]);
      };
      await go();await expect(n);
      await key.press('ArrowUp');await expect(n-1);
      await key.press('ArrowDown');await expect(n);
      await check(source,source);
      await cell.evaluate(el=>el.setSelectionRange(3,4,'backward'));
      await key.press('Delete');await expect(n,'月🌙光');
      const cut=source.replace(row(n),row(n,'月🌙光'));
      await check(source,cut);
      await key.press('Meta+z');await expect(n);await check(source,source);
      assert.deepEqual(await cell.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]),[3,4,'backward']);
      await key.insertText('北|南');await expect(n,'月🌙北|南光');
      const draft=source.replace(row(n),row(n,'月🌙北\\|南光'));
      const final=source.replace(row(n),row(n,'月🌙北\\|南风光'));
      await check(source,draft);
      await save('liveSavePages',async()=>key.insertText('风'));
      await expect(n,'月🌙北|南风光');await disk(draft);await check(draft,final);
      await key.press('Meta+z');await expect(n,'月🌙北|南光');await check(draft,draft);
      await key.press('Meta+Shift+z');await expect(n,'月🌙北|南风光');await check(draft,final);
      await save('liveSavePages');await disk(final);await expect(n,'月🌙北|南风光');
      await key.press('Meta+z');await expect(n,'月🌙北|南光');await check(final,draft);
      assert.deepEqual(await cell.evaluate(el=>[el.selectionStart,el.selectionEnd]),[6,6]);
      await key.press('Meta+Shift+z');await expect(n,'月🌙北|南风光');await check(final,final);
      assert.deepEqual(await cell.evaluate(el=>[el.selectionStart,el.selectionEnd]),[7,7]);
      await open();await go();await expect(n,'月🌙北|南风光');await check(final,final);
      await key.press('ArrowDown');await expect(n+1);
      await key.press('ArrowUp');await expect(n,'月🌙北|南风光');await disk(final);
      // The LF belongs to the native control only. Force a save with
      // that caret just beyond the break and type while the host is busy.
      await cell.evaluate(el=>el.setSelectionRange(3,3));
      await key.press('Shift+Enter');await expect(n,'月🌙\n北|南风光');
      const lines=source.replace(row(n),row(n,'月🌙<br />北\\|南风光'));
      const late=source.replace(row(n),row(n,'月🌙<br />东北\\|南风光'));
      const joined=source.replace(row(n),row(n,'月🌙东北\\|南风光'));
      await check(final,lines);
      await save('liveSavePages',async()=>key.insertText('东'));
      await expect(n,'月🌙\n东北|南风光');await disk(lines);await check(lines,late);
      await key.press('Meta+z');await expect(n,'月🌙\n北|南风光');await check(lines,lines);
      assert.equal(await cell.evaluate(el=>el.selectionStart),4);
      await key.press('Meta+Shift+z');await expect(n,'月🌙\n东北|南风光');await check(lines,late);
      await save('liveSavePages');await disk(late);
      await open();await go();await expect(n,'月🌙\n东北|南风光');await check(late,late);
      await cell.evaluate(el=>el.setSelectionRange(4,4));
      await key.press('Backspace');await expect(n,'月🌙东北|南风光');await check(late,joined);
      await key.press('Meta+z');await expect(n,'月🌙\n东北|南风光');await check(late,late);
      await key.press('Meta+Shift+z');await expect(n,'月🌙东北|南风光');await check(late,joined);
      await save('liveSavePages');await disk(joined);
      await open();await go();await expect(n,'月🌙东北|南风光');await check(joined,joined);
      // The save checkpoint owns the formatted selection. A replacement
      // made while its reply is held must not leak into that first save.
      await cell.evaluate(el=>el.setSelectionRange(3,8,'backward'));
      await key.press('Meta+b');await expect(n,'月🌙**东北|南风**光');
      const formatted=source.replace(row(n),row(n,'月🌙**东北\\|南风**光'));
      const changed=source.replace(row(n),row(n,'月🌙**晴\\|雨**光'));
      await check(joined,formatted);
      assert.equal(await p.locator('.mac-cell-sheet strong').textContent(),'东北|南风');
      await save('liveSavePages',async()=>key.insertText('晴|雨'));
      await expect(n,'月🌙**晴|雨**光');await disk(formatted);await check(formatted,changed);
      await key.press('Meta+z');await expect(n,'月🌙**东北|南风**光');
      assert.deepEqual(await cell.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]),[5,10,'backward']);
      await check(formatted,formatted);
      await key.press('Meta+Shift+z');await expect(n,'月🌙**晴|雨**光');await check(formatted,changed);
      await save('liveSavePages');await disk(changed);
      await open();await go();await expect(n,'月🌙**晴|雨**光');await check(changed,changed);
      await cell.evaluate(el=>el.setSelectionRange(6,6));
      await key.press('Meta+b');await expect(n,'月🌙晴|雨光');
      await key.press('Meta+z');await expect(n,'月🌙**晴|雨**光');await check(changed,changed);
      // Hold the real save reply while the denominator slot is selected.
      // Check every byte and the slot itself on both sides of undo.
      await p.evaluate(()=>state.inline=true);
      await key.press('Tab');await expect(n,'$x^2$');
      await cell.evaluate(el=>el.setSelectionRange(1,4));
      await p.locator('.inline-preview msup').waitFor();
      await key.type('\\fr');await p.locator('.math-completions').waitFor();
      await key.press('Tab');await expect(n,'$\\frac{a}{b}$');
      await key.type('u');await key.press('Tab');
      const picked=()=>cell.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd));
      assert.equal(await picked(),'b');
      const withMath=body=>source.replace(row(n),()=>
        row(n,'月🌙**晴\\|雨**光').replace('$x^2$',()=>'$'+body+'$'));
      const withFraction=bottom=>withMath('\\frac{u}{'+bottom+'}');
      const first=withFraction('b'),second=withFraction('v');
      await check(changed,first);
      await save('liveSavePages',async()=>key.insertText('v'));
      await expect(n,'$\\frac{u}{v}$');await disk(first);await check(first,second);
      await key.press('Meta+z');await expect(n,'$\\frac{u}{b}$');
      assert.equal(await picked(),'b');await check(first,first);
      await key.press('Meta+Shift+z');await expect(n,'$\\frac{u}{v}$');await check(first,second);
      await save('liveSavePages');await disk(second);
      await open();await go();await expect(n,'月🌙**晴|雨**光');
      await key.press('Tab');await expect(n,'$\\frac{u}{v}$');await check(second,second);
      await cell.evaluate(el=>el.setSelectionRange(1,el.value.length-1,'backward'));
      await key.type('abc');await expect(n,'$abc$');
      const replaced=withMath('abc'),complete=withMath('abcdef');
      await check(second,replaced);
      await save('liveSavePages',async()=>key.type('def'));
      await expect(n,'$abcdef$');await disk(replaced);await check(replaced,complete);
      await key.press('Meta+z');await expect(n,'$abc$');await check(replaced,replaced);
      await key.press('Meta+z');await expect(n,'$\\frac{u}{v}$');await check(replaced,second);
      assert.equal(await picked(),'\\frac{u}{v}');
      await key.press('Meta+Shift+z');await expect(n,'$abc$');await check(replaced,replaced);
      await key.press('Meta+Shift+z');await expect(n,'$abcdef$');await check(replaced,complete);
      await save('liveSavePages');await disk(complete);
      await open();await go();await key.press('Tab');await expect(n,'$abcdef$');await check(complete,complete);
      console.log('Verified split',split,'at byte',at,'in',Buffer.byteLength(complete),'bytes with live formatting, TeX slots and grouped typing');
    });
  }
}
