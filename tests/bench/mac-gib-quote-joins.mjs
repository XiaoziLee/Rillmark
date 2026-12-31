// RILLMARK_MAC_GIB_QUOTE_JOINS_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {wheelTargets} from './mac-paragraph-scroll.mjs';
import {sampleRegions} from '../helpers/mac-sample-regions.mjs';

const bytes=2**30,region=2**21,gap=(bytes-3*region)/2,page=65536;
const samples=[
  ['River','清晨 **薄雾**\n水面 🌿\r\n*微光*','清晨 **薄雾**\n> 水面 🌿\r\n> *微光*'],
  ['Bridge','### 傍晚 **归帆** ###','傍晚 **归帆**'],
  ['Coast','8. 灯🌙\n9. 港口\r\n10. 海风','灯🌙\r\n\n9. 港口\r\n10. 海风'],
];
const left=(i,n)=>'> '+samples[i][0]+n+' **岸边** 🌊';
const source=(i,n)=>left(i,n)+'\n\r\n'+samples[i][1];
function fixture(i){
  const text=Array.from({length:4096},(_,n)=>{
    const header=(i||n?'':'\ufeff')+'\r\n\r\n'+source(i,n)+'\r\n\r\n';
    const width=512-Buffer.byteLength(header)-4;
    return header+'水'.repeat(Math.floor(width/3))+'.'.repeat(width%3)+'\r\n\r\n';
  }).join('');
  assert.equal(Buffer.byteLength(text),region);
  return text;
}
function merged(before,i,n,word=''){
  const from=source(i,n);
  assert.equal(before[i].split(from).length,2);
  return before.map((s,j)=>j===i?s.replace(from,left(i,n)+word+samples[i][2]):s);
}

export async function macGiBQuoteJoins(exercise){
  const parts=samples.map((_,i)=>fixture(i)),bands=sampleRegions(parts,[gap,gap]);
  await exercise(parts,async({p,key,open,check,disk,history,save})=>{
    const {pick,windows,report}=wheelTargets(p);
    const ready=()=>p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&
      !paper.hasAttribute('data-context-pending')&&paper.querySelector('.flow-run blockquote > p strong'));
    // Thousands of neighbouring lists start with the same lamp. Only
    // the edited one starts with 港口, whose literal number is still 9.
    const checkNumber=async()=>{
      await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending')&&!flow.reading&&
        [...paper.querySelectorAll('ol')].some(o=>o.firstElementChild?.textContent.trim()==='港口'));
      assert.deepEqual(await p.evaluate(()=>[...paper.querySelectorAll('ol')]
        .filter(o=>o.firstElementChild?.textContent.trim()==='港口').map(o=>o.start)),[8]);
    };
    let expected=parts,late;
    await disk(parts);
    for(const [i,offset,limit] of [[0,0,330],[1,bytes/2,2390],[2,bytes-10*page,2460]]){
      if(i){
        await key.press('Escape');
        await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),offset/page);
      }
      await ready();
      const n=await pick(i===2?-1:1,limit,'blockquote > p',samples[i][0],'strong',480);
      await key.press('Meta+ArrowRight');
      const caret=()=>p.evaluate(()=>active.field.value.slice(0,active.field.selectionStart));
      assert.equal(await caret(),left(i,n));
      const before=expected;
      expected=merged(before,i,n);
      await key.press('Delete');await check(parts,expected);
      assert.equal(await caret(),left(i,n));
      await history();await check(parts,before);
      await history(true);await check(parts,expected);
      assert.equal(await caret(),left(i,n));
      if(i===2){
        late=merged(before,i,n,'晚');
        await checkNumber();
      }
    }
    await disk(parts);
    await save('liveSavePages',async()=>{
      await key.insertText('晚');await check(parts,late);await checkNumber();
    });
    await disk(expected);await check(expected,late);await checkNumber();
    await history();await check(expected,expected);await checkNumber();
    await history(true);await check(expected,late);await checkNumber();
    await save('liveSavePages');await disk(late);await check(late,late);await checkNumber();
    await history();await check(late,expected);await checkNumber();
    await history(true);await check(late,late);await checkNumber();
    await open();await ready();await check(late,late);await disk(late);
    assert.ok(windows.size>=6,JSON.stringify(report()));
    console.log(JSON.stringify({...report(),bytes,comparisons:bands.comparisons}));
  },bands);
}
