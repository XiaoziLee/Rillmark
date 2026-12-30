// Choose RILLMARK_MAC_GIB_QUOTES_ONLY=1 to repeat the same checks with quoted paragraphs.
// RILLMARK_MAC_GIB_LISTS_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {wheelTargets} from './mac-paragraph-scroll.mjs';
import {sampleRegions} from '../helpers/mac-sample-regions.mjs';

const bytes=2**30,page=65536,region=2**21,gap=(bytes-3*region)/2;
const zones=['Brook','Lake','River'],start=[7,12,98];
const label=(i,n)=>zones[i]+n+' **岸边** 🌊 ';
const body='水面泛起微光，远处的帆船正向下游驶去。'.repeat(3);
const fixture=quote=>zones.map((_,i)=>{
  const list=(i?'':'\ufeff')+'\r\n'+Array.from({length:8192},(_,n)=>
    (quote?'> ':(n?1:start[i])+'. ')+label(i,n)+body+(n%3?'\r\n':'\n')+(quote?'>\r\n':'')).join('');
  const rest=region-Buffer.byteLength(list)-4;
  return list+'\r\n'+'z'.repeat(rest)+'\r\n';
});
const replace=(areas,i,n,value)=>areas.map((s,j)=>{
  if(i!==j)return s;
  assert.equal(s.split(label(i,n)).length,2);
  return s.replace(label(i,n),value);
});

export const macGiBLists=exercise=>scrollRows(exercise,false);
export const macGiBQuotes=exercise=>scrollRows(exercise,true);

async function scrollRows(exercise,quote){
  const parts=fixture(quote);
  const bands=sampleRegions(parts,[gap,gap]);
  await exercise(parts,async({p,key,open,check,disk,history,save})=>{
    const {pick,report,windows}=wheelTargets(p);
    const selector=quote?'blockquote > p':'ol > li';
    const ready=()=>p.waitForFunction(selector=>state.large&&!flow.reading&&!pageBusy&&
      !paper.hasAttribute('data-context-pending')&&paper.querySelector('.flow-run '+selector+' strong'),selector);
    const select=async(i,limit,at)=>{
      if(at){
        await key.press('Escape');
        await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),at/page);
      }
      await ready();
      const n=await pick(i===2?-1:1,limit,selector,zones[i],'strong',560);
      const [prefix,ordinal]=await p.evaluate(quote=>{
        if(quote)return [active.node.querySelector('.mac-quote-line .inline-caret')?.closest('.mac-quote-line').textContent];
        const li=active.node.querySelector('.inline-caret')?.closest('li');
        return [li?.textContent.slice(0,15),li?.parentElement.start+Array.from(li?.parentElement.children??[]).indexOf(li)];
      },quote);
      assert.ok(prefix?.startsWith(zones[i]+n+' '),'click focused the correct formatted row');
      if(!quote)assert.equal(ordinal,start[i]+n);
      await key.press('Meta+ArrowLeft');
      assert.equal(await p.evaluate(()=>active.field.value.slice(active.field.selectionStart).split(' ')[0]),zones[i]+n);
      return n;
    };
    const replay=async(before,after)=>{
      await check(parts,after);await history();await check(parts,before);
      await history(true);await check(parts,after);
    };
    await disk(parts);
    const a=await select(0,1550);
    await key.insertText('早');
    const first=replace(parts,0,a,'早'+label(0,a));
    await replay(parts,first);
    const b=await select(1,6250,bytes/2);
    await key.press('Delete');
    const second=replace(first,1,b,label(1,b).slice(1));
    await replay(first,second);
    const c=await select(2,5000,bytes-12*page);
    await key.insertText('暮');
    const third=replace(second,2,c,'暮'+label(2,c));
    await replay(second,third);
    const late=replace(third,2,c,'色'+label(2,c));
    await disk(parts);
    await save('liveSavePages',async()=>{
      await key.insertText('色');await check(parts,late);
    });
    await disk(third);await check(third,late);
    await history();await check(third,third);
    await history(true);await check(third,late);
    await save('liveSavePages');await check(late,late);await disk(late);
    await open();await ready();await check(late,late);await disk(late);
    assert.ok(windows.size>=9,JSON.stringify(report()));
    console.log(JSON.stringify({...report(),bytes,comparisons:bands.comparisons}));
  },bands);
}
