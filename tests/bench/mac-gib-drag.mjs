// RILLMARK_MAC_GIB_DRAG_ONLY=1. Place a heading and the paragraph
// below it on different native disk pages, including after a long scroll.
import assert from 'node:assert/strict';
import {wheelTargets} from './mac-paragraph-scroll.mjs';
import {sampleRegions} from '../helpers/mac-sample-regions.mjs';
import {macTextPoint} from '../helpers/mac-text-point.mjs';
import {startPreedit} from '../helpers/preedit.mjs';

const bytes=2**30,region=2**21,page=65536,gap=(bytes-3*region)/2;
const zones=['上游','中游','下游'];
const suffix=n=>String(n).padStart(3,'0');
const label=(i,n)=>(n%16?'沿途':zones[i])+n+' ';
const parts=zones.map((_,i)=>Array.from({length:512},(_,n)=>{
  const before=(i===0&&n===0?'\ufeff':'')+label(i,n)+'Morning'+suffix(n)+' 水面🌙\r\n\r\n'+
    '- [x] 灯火'+n+'\r\n\n> 船头与波纹'+n+'\n\n';
  const after='\r\n\r\n### 航行 **笔记** Coast'+suffix(n+1)+'\r\n\r\n';
  return before+'p'.repeat(4096-Buffer.byteLength(before+after))+after;
}).join(''));
const size=parts=>parts.reduce((n,s)=>n+Buffer.byteLength(s),2*gap);
assert.equal(size(parts),bytes);

export async function macGiBDrag(exercise){
  const bands=sampleRegions(parts,[gap,gap]);
  await exercise(parts,async({p,key,save,history,open,disk,check})=>{
    const {pick,windows,report}=wheelTargets(p);
    const ime=await startPreedit(p);
    const ready=()=>p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&
      !paper.hasAttribute('data-context-pending')&&paper.querySelector('.flow-run h3'));
    const selected=async(cut,back,split)=>{
      const result=await p.evaluate(()=>{
        const s=streamSelection.current;
        return [s?.data?.text,s?.span.direction,s?.span.start.page,s?.span.end.page,document.activeElement.id];
      });
      assert.deepEqual([result[0],result[1],result[4]],[cut.replaceAll('\r\n','\n'),back?'backward':'forward','stream-selection']);
      if(split)assert.equal(result[2]+1,result[3],'selection must cross the 64 KiB boundary');
    };
    const drag=async(i,limit,offset,back)=>{
      if(offset){
        await key.press('Escape');
        await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),offset/page);
      }
      await ready();
      const n=await pick(i===2?-1:1,limit,'p',zones[i],null,720);
      assert.equal(n%16,0);
      await key.press('Escape');await ready();
      const top='Coast'+suffix(n),bottom='Morning'+suffix(n);
      let title=await macTextPoint(p,top,2);
      if(title[1]<90){
        await p.mouse.wheel(0,-140);
        await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
        title=await macTextPoint(p,top,2);
      }
      const end=await macTextPoint(p,bottom,4),via=await macTextPoint(p,bottom,1);
      await p.mouse.click(...via);
      assert.ok(await p.evaluate(word=>document.activeElement===active?.field&&active.field.value.includes(word),bottom));
      const [start,finish]=back?[end,title]:[title,end];
      await p.mouse.move(...start);await p.mouse.down();
      if(back)await p.mouse.move(...via,{steps:4});
      await p.mouse.move(...finish);await p.mouse.up();
      const cut=top.slice(2)+'\r\n\r\n'+label(i,n)+bottom.slice(0,4);
      await selected(cut,back,true);
      return cut;
    };
    function splice(expected,i,cut,word){
      const source=expected[i];
      assert.ok(source.includes(cut)&&source.indexOf(cut)===source.lastIndexOf(cut));
      return expected.map((s,j)=>j===i?s.replace(cut,word):s);
    }
    const undo=async(cut,back,base,expected)=>{
      await key.press('Meta+z');
      await p.waitForFunction(()=>!flow.reading&&!pageBusy&&!!(streamSelection.current?.data||active?.field));
      await check(base,expected);
      await selected(cut,back,false);
    };
    await ready();await disk(parts);
    const first=await drag(0,75,0,true);
    await key.insertText('清晨');
    const a=splice(parts,0,first,'清晨');
    await check(parts,a);await undo(first,true,parts,parts);
    await history(true);await check(parts,a);
    const middle=await drag(1,340,bytes/2,false);
    await key.press('Backspace');
    const b=splice(a,1,middle,'');
    await check(parts,b);await undo(middle,false,parts,a);
    await history(true);await check(parts,b);await disk(parts);
    const last=await drag(2,390,bytes-4*page,true);
    const c=splice(b,2,last,'晚霞🌄');
    await save('liveSavePages',async()=>{
      await ime.compose('wan');await ime.compose('');await selected(last,true,true);await check(parts,b);
      await ime.compose('wanxia');await ime.commit('晚霞🌄');await check(parts,c);
    });
    await disk(b);await check(b,c);
    await undo(last,true,b,b);
    await history(true);await check(b,c);
    await save('liveSavePages');await disk(c);await check(c,c);
    await open();await ready();await disk(c);await check(c,c);
    assert.ok(windows.size>=6);
    console.log(JSON.stringify({...report(),bytes,finalBytes:size(c),comparisons:bands.comparisons}));
  },bands);
}
