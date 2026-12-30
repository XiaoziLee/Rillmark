// RILLMARK_MAC_GIB_TITLES_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {wheelTargets} from './mac-paragraph-scroll.mjs';
import {sampleRegions} from '../helpers/mac-sample-regions.mjs';

const bytes=2**30,region=2**21,page=65536,gap=(bytes-3*region)/2;
const zones=['上游','中游','下游'],tags=['h1','h3','h2'];
const title=(i,n,tail='🌙')=>zones[i]+n+' **河岸** '+tail;
const line=(i,n,tail)=>['','### ',''][i]+title(i,n,tail)+['\r\n====',' ###','\r\n----'][i];
const parts=zones.map((_,i)=>Array.from({length:512},(_,n)=>{
  const s=(i===0&&n===0?'\ufeff':'')+line(i,n)+'\r\n\r\n微光'+n+(n%3?'\r\n\r\n':'\n\n');
  return s+'p'.repeat(4096-Buffer.byteLength(s)-4)+'\r\n\r\n';
}).join(''));
const replace=(input,i,a,b)=>input.map((s,j)=>{
  if(i!==j)return s;
  assert.ok(s.includes(a)&&s.indexOf(a)===s.lastIndexOf(a));
  return s.replace(a,b);
});
const size=parts=>parts.reduce((n,s)=>n+Buffer.byteLength(s),2*gap);
assert.equal(size(parts),bytes);
export async function macGiBTitles(exercise){
  const bands=sampleRegions(parts,[gap,gap]);
  await exercise(parts,async({p,key,save,history,open,disk,check})=>{
    const {pick,windows,report}=wheelTargets(p);
    const ready=()=>p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&
      !paper.hasAttribute('data-context-pending')&&paper.querySelector('.flow-run h1,.flow-run h2,.flow-run h3'));
    const field=p.locator('textarea');
    const select=async(i,limit,offset)=>{
      if(offset){
        await key.press('Escape');
        await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),offset/page);
      }
      await ready();
      const n=await pick(i===2?-1:1,limit,tags[i],zones[i],'strong',640);
      assert.equal(await field.inputValue(),line(i,n).replace('\r\n','\n'));
      await key.press('Meta+ArrowRight');
      const end=title(i,n).length+(i===1?4:0);
      assert.deepEqual(await field.evaluate(f=>[f===document.activeElement,f.selectionStart,f.selectionEnd]),[true,end,end]);
      assert.equal(await p.locator('.inline-sheet '+tags[i]).textContent(),title(i,n).replaceAll('**',''));
      return n;
    };
    const replay=async(before,after)=>{
      await check(parts,after);await history();await check(parts,before);
      await history(true);await check(parts,after);
    };
    await disk(parts);
    const h=await select(0,67);
    await key.insertText('晚');
    const first=replace(parts,0,line(0,h),line(0,h,'🌙晚'));
    await replay(parts,first);
    await key.press('Delete');
    const joined=replace(first,0,line(0,h,'🌙晚')+'\r\n\r\n微光'+h,line(0,h,'🌙晚微光'+h));
    await replay(first,joined);
    const m=await select(1,331,bytes/2);
    await key.press('Backspace');
    const removed=replace(joined,1,line(1,m),line(1,m,''));
    await replay(joined,removed);
    await key.insertText('潮');
    const second=replace(removed,1,line(1,m,''),line(1,m,'潮'));
    await replay(removed,second);await disk(parts);
    const j=await select(2,377,bytes-4*page);
    await key.press('Meta+3');
    const third=replace(second,2,line(2,j),'### '+title(2,j));
    await replay(second,third);
    const late=replace(third,2,'### '+title(2,j),'### '+title(2,j,'🌙归'));
    await save('liveSavePages',async()=>{
      await key.insertText('归');await check(parts,late);
    });
    await disk(third);await check(third,late);
    await history();await check(third,third);
    await history(true);await check(third,late);
    await save('liveSavePages');await check(late,late);await disk(late);
    await open();await ready();await check(late,late);await disk(late);
    assert.ok(windows.size>=6);
    console.log(JSON.stringify({...report(),bytes,finalBytes:size(late),comparisons:bands.comparisons}));
  },bands);
}
