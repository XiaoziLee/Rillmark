// RILLMARK_MAC_GIB_WRITING_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
// Begin at an ordinary paragraph in the middle of a real GiB file.
// All block markers are typed one key at a time, without resetting focus.
import assert from 'node:assert/strict';
import {wheelTargets} from './mac-paragraph-scroll.mjs';
import {sampleRegions} from '../helpers/mac-sample-regions.mjs';

const bytes=2**30,region=2**21,page=65536,gap=(bytes-3*region)/2;
const zones=['上游','中游','下游'],line=(i,n)=>zones[i]+n+' 河岸🌙';
const parts=zones.map((_,i)=>Array.from({length:512},(_,n)=>{
  const s=(i===0&&n===0?'\ufeff':'')+line(i,n)+'\r\n\r\n草木'+n+(n%3?'\r\n\r\n':'\n\n');
  return s+'p'.repeat(4096-Buffer.byteLength(s)-4)+'\r\n\r\n';
}).join(''));
const formula='\\(\\frac{1}{\\sqrt{2\\pi}}\\)';
const title='### 晚风',quote='> 水面\r\n>\r\n> 倒影',task='- [ ] 划船';
const para='\r\n\r\n';

export async function macGiBWriting(exercise){
  const bands=sampleRegions(parts,[gap,gap]);
  await exercise(parts,async({p,key,save,history,open,disk,check})=>{
    const {pick,windows,report}=wheelTargets(p);
    const ready=()=>p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&
      !paper.hasAttribute('data-context-pending')&&paper.querySelector('.flow-run p'));
    const enter=()=>key.press('Enter');
    const field=p.locator('textarea');
    const see=async selector=>assert.ok(await p.locator(selector).isVisible(),selector);
    await ready();await disk(parts);
    await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),bytes/2/page);
    await ready();
    const n=await pick(1,335,'p',zones[1]);
    assert.ok(windows.size>2);
    const anchor=line(1,n);
    assert.equal(await field.inputValue(),anchor);
    await key.press('Meta+ArrowRight');
    await enter();
    const written=(...lines)=>parts.map((s,i)=>i!==1?s:s.replace(anchor,[anchor,...lines].join(para)));
    await key.type('### ');await see('.mac-structured h3');
    await key.insertText('晚风');await enter();
    assert.equal(await p.locator('.flow-run h3').textContent(),'晚风');
    await key.type('> ');await see('.mac-structured blockquote');
    await key.insertText('水面');await enter();await key.insertText('倒影');
    assert.equal(await field.inputValue(),quote.replaceAll('\r\n','\n'));
    await enter();await enter();
    await key.type('- [ ] ');await see('.mac-live-task');
    await key.insertText('划船');await enter();await enter();
    await key.insertText('曲线 ');await key.insertText(formula);
    await see('.inline-sheet .rm-script-root');
    const draft=written(title,quote,task,'曲线 '+formula);
    await check(parts,draft);
    await key.press('Shift+ArrowLeft');
    assert.equal(await field.evaluate(f=>f.value.slice(f.selectionStart,f.selectionEnd)),formula);
    await key.press('Backspace');
    const deleted=written(title,quote,task,'曲线 ');
    await check(parts,deleted);await history();await check(parts,draft);
    await history(true);await check(parts,deleted);await history();await check(parts,draft);
    await disk(parts);
    const late=written(title,quote,task,'曲线 '+formula+'。');
    await save('liveSavePages',async()=>{
      await key.press('ArrowRight');await key.insertText('。');await check(parts,late);
    });
    await disk(draft);await check(draft,late);
    await history();await check(draft,draft);await history(true);await check(draft,late);
    await save('liveSavePages');await disk(late);await check(late,late);
    await open();await ready();await check(late,late);await disk(late);
    // Locate the anchor independently from the generated source. Each
    // page holds exactly sixteen 4 KiB records, with mixed line endings.
    const middle=bytes/2-region/2,first=n-n%16;
    const prefix=parts[1].slice(parts[1].indexOf(line(1,first)),parts[1].indexOf(anchor));
    assert.equal(Buffer.byteLength(prefix),4096*(n-first));
    const point={page:(middle+4096*first)/page,offset:prefix.replaceAll('\r\n','\n').length};
    await p.evaluate(pt=>flow.jump(pt,pt,false),point);
    await ready();
    await see('.flow-run h3');await see('.flow-run blockquote');
    await see('.flow-run input[type=checkbox]');await see('.flow-run .rm-script-root');
    console.log(JSON.stringify({...report(),bytes,comparisons:bands.comparisons}));
  },bands);
}
