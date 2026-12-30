// RILLMARK_MAC_GIB_NOTES_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
// The native adapter writes and checks the complete file. Only three
// two-MiB regions and the resulting byte patches enter the JS test process.
import assert from 'node:assert/strict';
import {wheelTargets} from './mac-paragraph-scroll.mjs';
import {sampleRegions} from '../helpers/mac-sample-regions.mjs';

const bytes=2**30,region=2**21,page=65536,gap=(bytes-3*region)/2;
const zones=['上游','中游','下游'];
const tex='\\frac{(1+(x-1)^2)^2}{2}',next='\\frac{1}{(a+b)^2}';
const row=(i,n,last='湾',math=tex)=>zones[i]+n+' 🌙 [^湾] $'+math+'$ 再看[^'+last+']。';
const note=(i,n,word='微光',math=tex)=>'[^湾]: '+zones[i]+n+' **'+word+'** 🌊 $'+math+'$。';
const parts=zones.map((_,i)=>Array.from({length:512},(_,n)=>{
  const s=(i===0&&n===0?'\ufeff':'')+row(i,n)+(n%3?'\r\n\r\n':'\n\n')+note(i,n)+'\r\n\r\n';
  return s+'p'.repeat(4096-Buffer.byteLength(s)-4)+'\r\n\r\n';
}).join(''));
function replace(parts,index,prior,next){
  return parts.map((s,i)=>{
    if(i!==index)return s;
    const pos=s.indexOf(prior);
    assert.ok(pos>=0&&pos===s.lastIndexOf(prior));
    return s.slice(0,pos)+next+s.slice(pos+prior.length);
  });
}
const length=parts=>parts.reduce((n,s)=>n+Buffer.byteLength(s),2*gap);
assert.equal(length(parts),bytes);
export async function macGiBNotes(exercise){
  const bands=sampleRegions(parts,[gap,gap]);
  await exercise(parts,async({p,key,save,history,open,disk,check})=>{
    const {pick,windows,report}=wheelTargets(p);
    const ready=()=>p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&
      !paper.hasAttribute('data-context-pending')&&paper.querySelector('.flow-run sup.mac-note'));
    const seek=async offset=>{
      await key.press('Escape');
      await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),offset/page);
      await ready();
    };
    const field=p.locator('textarea');
    const selection=()=>field.evaluate(f=>[f===document.activeElement,f.selectionStart,f.selectionEnd]);
    const marker=async(i,limit)=>{
      const n=await pick(1,limit,'section.paragraph > p',zones[i],'.footnote-ref:last-of-type sup');
      const line=row(i,n),start=line.lastIndexOf('湾');
      assert.equal(await field.inputValue(),line);
      const [focus,a,b]=await selection();
      assert.ok(focus&&a===b&&(a===start||a===start+1),JSON.stringify([a,b,start]));
      if(a===start)await key.press('ArrowRight');
      assert.deepEqual(await selection(),[true,start+1,start+1]);
      assert.deepEqual(await p.locator('.inline-sheet sup.mac-note').allTextContents(),['湾','[^湾]']);
      assert.equal(await p.locator('.inline-sheet mfrac').count(),1);
      return n;
    };
    await ready();await disk(parts);
    const h=await marker(0,67);
    await key.insertText('月');
    const first=replace(parts,0,row(0,h),row(0,h,'湾月'));
    await check(parts,first);await history();await check(parts,parts);
    await history(true);await check(parts,first);

    await seek(bytes/2);
    const m=await marker(1,331);
    await key.press('Backspace');
    const removed=replace(first,1,row(1,m),row(1,m,''));
    await check(parts,removed);await history();await check(parts,first);
    await history(true);await check(parts,removed);
    await p.locator('.inline-sheet mfrac').click();
    const at=row(1,m).indexOf(tex);
    assert.deepEqual(await selection(),[true,at,at+tex.length]);
    await key.insertText(next);
    const second=replace(removed,1,row(1,m,''),row(1,m,'',next));
    await check(parts,second);await history();await check(parts,removed);
    await history(true);await check(parts,second);await disk(parts);

    await seek(bytes-4*page);
    const j=await pick(-1,377,'aside.mac-definition > p',zones[2],'strong',640);
    assert.equal(await field.inputValue(),note(2,j));
    const mid=note(2,j).indexOf('微')+1;
    assert.deepEqual(await selection(),[true,mid,mid]);
    await key.insertText('月');
    const third=replace(second,2,note(2,j),note(2,j,'微月光'));
    await check(parts,third);
    const late=replace(third,2,note(2,j,'微月光'),note(2,j,'微月光',next));
    await save('liveSavePages',async()=>{
      await p.locator('.inline-sheet mfrac').click();
      const pos=note(2,j,'微月光').indexOf(tex);
      assert.deepEqual(await selection(),[true,pos,pos+tex.length]);
      await key.insertText(next);await check(parts,late);
    });
    await disk(third);await check(third,late);
    await history();await check(third,third);
    await history(true);await check(third,late);
    await save('liveSavePages');await check(late,late);await disk(late);
    await open();await ready();await check(late,late);await disk(late);
    assert.ok(windows.size>=6);
    console.log(JSON.stringify({...report(),bytes,finalBytes:length(late),comparisons:bands.comparisons}));
  },bands);
}
