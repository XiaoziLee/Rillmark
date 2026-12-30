// One Rust scan consumes at most 127 pages plus a lookahead page.
// Exercise an inherited fence at the first checkpoint and a split label
// at the second, using a real file with a later, conflicting definition.
import assert from 'node:assert/strict';

const page=65536;
const intro='A [reading][海🌊湾] and $\\frac{x_\\alpha}{y_\\beta}$.';
const fragment='[海🌊';
const pad=(before='',after='')=>{
  const size=page-Buffer.byteLength(before+after)-4;
  return before+('p'.repeat(1020)+'\r\n\r\n').repeat(Math.floor(size/1024))+
    'x'.repeat(size%1024)+'\r\n\r\n'+after;
};
const source=Array.from({length:256},(_,i)=>{
  if(i===0)return pad('\ufeff'+intro+'\r\n\r\n');
  if(i===125)return pad('~~~md\r\n');
  if(i===127)return pad('[海🌊湾]: #Code\r\n\r\n');
  if(i===129)return pad('~~~\r\n\r\n');
  if(i===253)return pad('',fragment);
  if(i===254)return pad('湾]: #Harbor "Tides"\r\n\r\n');
  if(i===255)return pad('[海🌊湾]: #Duplicate\r\n\r\n');
  return pad();
}).join('');
assert.equal(Buffer.byteLength(source),256*page);

export async function macReferenceSeams(exercise){
  await exercise(source,async({p,key,history,edit,open,save,disk,check,delayRead})=>{
    p.setDefaultTimeout(20000);
    const ready=()=>p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&fileInfo.referenceIndex);
    const verify=async heading=>{
      await p.waitForFunction(id=>paper.querySelector('a[data-heading]')?.dataset.heading===id,heading);
      assert.deepEqual(await p.evaluate(()=>[...paper.querySelectorAll('a[data-heading]')].map(a=>a.dataset.heading)),[heading]);
    };
    await ready();await verify('Harbor');await disk(source);
    const revised=source.replace('#Harbor','#Coast');
    await edit(254,'#Harbor','#Coast');await check(source,revised);
    await key.press('Escape');
    await p.evaluate(()=>flow.jump({page:0,offset:0},undefined,false));
    await verify('Coast');
    await p.evaluate(()=>draw(1));
    await history();await check(source,source);
    await history(true);await check(source,revised);
    await save('liveSavePages');await disk(revised);await check(revised,revised);

    // While a genuine native read is in flight, leave a backwards
    // selection in the edited source and make sure it stays attached.
    const late=revised.replace(intro,intro+'🌙');
    await delayRead(127,open,async()=>{
      await p.evaluate(pos=>{draw(pos);window.fieldAtStart=active.field},intro.length);
      await key.insertText('🌙');
      await p.evaluate(()=>active.field.setSelectionRange(3,10,'backward'));
      await check(revised,late);
    },'readReferences');
    await p.locator('.inline-sheet a').waitFor();
    assert.deepEqual(await p.evaluate(()=>[active.field===fieldAtStart,fieldAtStart.selectionStart,
      fieldAtStart.selectionEnd,fieldAtStart.selectionDirection,referenceIndex.select('[海🌊湾]')['海🌊湾'][0]]),
      [true,3,10,'backward','#Coast']);
    await key.press('Escape');await verify('Coast');
    await save('liveSavePages');await disk(late);await open();await ready();await verify('Coast');
    await disk(late);await check(late,late);
  });
}
