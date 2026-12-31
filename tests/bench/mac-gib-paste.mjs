// RILLMARK_MAC_GIB_PASTE_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {wheelTargets} from './mac-paragraph-scroll.mjs';
import {sampleRegions} from '../helpers/mac-sample-regions.mjs';
import {pasteText} from '../helpers/mac-paste.mjs';

const bytes=2**30,page=65536,region=2**21,gap=(bytes-3*region)/2;
const samples=[
  ['### ','Ferry','h3','甲\n\n> 水面 **明亮**\n\n乙','甲\r\n\r\n> 水面 **明亮**\r\n\r\n乙'],
  ['> ','Bridge','blockquote > p','甲\r\n\r\n乙🌱','甲\r\n>\r\n> 乙🌱'],
  ['8. ','Shore','ol > li','甲\n乙','甲\r\n   乙\r\n9. '],
];
const title=(i,n)=>samples[i][0]+samples[i][1]+n+' **岸边** 🌊 Left';
const source=(i,n)=>title(i,n)+'Right'+(i===2?'\n9. 终点':'');
function fixture(i){
  const part=Array.from({length:4096},(_,n)=>{
    const line=(i||n?'':'\ufeff')+'\r\n\r\n'+source(i,n)+'\r\n\r\n';
    const width=512-Buffer.byteLength(line)-4;
    return line+'水'.repeat(Math.floor(width/3))+'.'.repeat(width%3)+'\r\n\r\n';
  }).join('');
  assert.equal(Buffer.byteLength(part),region);
  return part;
}
function replace(parts,i,from,to){
  assert.equal(parts[i].split(from).length,2);
  return parts.map((s,j)=>i===j?s.replace(from,to):s);
}

export async function macGiBPaste(exercise){
  const parts=samples.map((_,i)=>fixture(i)),bands=sampleRegions(parts,[gap,gap]);
  await exercise(parts,async({p,key,open,check,disk,history,save})=>{
    const {pick,report,windows}=wheelTargets(p);
    const ready=selector=>p.waitForFunction(selector=>state.large&&!flow.reading&&!pageBusy&&
      !paper.hasAttribute('data-context-pending')&&paper.querySelector('.flow-run '+selector+' strong'),selector);
    const suffix=()=>p.evaluate(()=>active.field.value.slice(active.field.selectionStart).split('\n')[0]);
    let current=parts,late;
    await disk(parts);
    for(const [i,offset,limit] of [[0,0,330],[1,bytes/2,2390],[2,bytes-10*page,2460]]){
      if(i){
        await key.press('Escape');
        await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),offset/page);
      }
      const [,label,selector,clip,added]=samples[i];
      await ready(selector);
      const n=await pick(i===2?-1:1,limit,selector,label,'strong',480);
      await key.press('Meta+ArrowRight');
      for(let j=0;j<5;j++)await key.press('ArrowLeft');
      assert.equal(await suffix(),'Right');
      const before=current,prefix=title(i,n)+added,end=i===2?'\n10. 终点':'';
      current=replace(before,i,source(i,n),prefix+'Right'+end);
      assert.ok(await pasteText(p,clip));await check(parts,current);
      assert.equal(await suffix(),'Right');
      await key.press('Delete');
      await check(parts,replace(before,i,source(i,n),prefix+'ight'+end));
      await history();await check(parts,current);
      await history();await check(parts,before);
      await history(true);await check(parts,current);
      assert.equal(await suffix(),'Right');
      if(i===2)late=replace(before,i,source(i,n),prefix+'灯\r\n   船\r\n10. Right\n11. 终点');
    }
    await disk(parts);
    await save('liveSavePages',async()=>{
      assert.ok(await pasteText(p,'灯\n船'));await check(parts,late);
    });
    await disk(current);await check(current,late);
    await history();await check(current,current);
    await history(true);await check(current,late);
    await save('liveSavePages');await disk(late);await check(late,late);
    await history();await check(late,current);
    await history(true);await check(late,late);
    await open();await ready('h3');await check(late,late);await disk(late);
    assert.ok(windows.size>=6,JSON.stringify(report()));
    console.log(JSON.stringify({...report(),bytes,comparisons:bands.comparisons}));
  },bands);
}
