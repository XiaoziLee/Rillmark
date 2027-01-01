// RILLMARK_MAC_GIB_READ_INPUT_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {wheelTargets} from './mac-paragraph-scroll.mjs';
import {sampleRegions} from '../helpers/mac-sample-regions.mjs';

const bytes=2**30,page=65536,region=2**21,gap=(bytes-3*region)/2;
const first=Array.from({length:512},(_,i)=>{
  const row=(i?'':'\ufeff')+'River'+i+' **current** 🌙\r\n\r\n';
  return row+'p'.repeat(4096-Buffer.byteLength(row)-2)+'\n\n';
}).join('');
const tail='\r\n\r\nFinal 👩🏽‍💻';
const last='End.\n\n'.repeat(Math.floor((region-Buffer.byteLength(tail))/6));
const parts=[first,'Middle\r\n'.repeat(region/8),last.padEnd(region-Buffer.byteLength(tail),' ')+tail];
assert.equal(parts.reduce((n,s)=>n+Buffer.byteLength(s),2*gap),bytes);

export async function macGiBReadInput(exercise){
  const bands=sampleRegions(parts,[gap,gap]);
  await exercise(parts,async({p,key,delayRead,check,history,disk,open,save})=>{
    const {pick,windows,report}=wheelTargets(p);
    await disk(parts);
    await pick(1,82,'p','River','strong',540);
    assert.ok(windows.size>=3);
    const owner=await p.evaluate(()=>documentId);
    const next=parts.slice();
    next[2]=parts[2].slice(0,-'👩🏽‍💻'.length)+'秋水';
    const edge=()=>p.waitForFunction(()=>!pageBusy&&!pendingSave&&!flow.reading&&!streamInput.pending);
    // A held native reply must neither edit the departure page nor
    // submit the old document snapshot in response to Command-S.
    await delayRead(bytes/page-2,()=>key.press('Meta+ArrowDown'),async()=>{
      await key.press('Backspace');await key.insertText('秋水🌙');await key.press('Backspace');
      await key.press('Meta+s');
      assert.ok(await p.evaluate(()=>streamInput.pending&&!pendingSave&&!dirty));
      await check(parts,parts);
    });
    await p.waitForFunction(id=>documentId!==id,owner,{timeout:60000});
    await edge();
    await check(next,next);await disk(next);
    // After a successful checkpoint, history must still recover the
    // full original grapheme, including its joiner and skin tone.
    const removed=next.slice(),typed=next.slice();
    removed[2]=next[2].slice(0,-2);
    typed[2]=next[2]+'🌙';
    for(const redo of [false,true,false]){
      for(const expected of redo?[removed,typed,next]:[typed,removed,parts]){
        await history(redo);
        await check(next,expected);
      }
    }
    await save('liveSavePages');await disk(parts);await check(parts,parts);
    await open();await edge();await check(parts,parts);await disk(parts);
    await key.press('Meta+ArrowDown');await edge();
    assert.ok(await p.evaluate(()=>active.field.value.endsWith('Final 👩🏽‍💻')));
    console.log(JSON.stringify({...report(),bytes,comparisons:bands.comparisons}));
  },bands);
}
