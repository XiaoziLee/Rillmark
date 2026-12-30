// RILLMARK_MAC_GIB_CODE_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {wheelTargets} from './mac-paragraph-scroll.mjs';
import {sampleRegions} from '../helpers/mac-sample-regions.mjs';

const bytes=2**30,region=2**21,page=65536,gap=(bytes-3*region)/2;
const zones=['spring','lake','sea'];
const fence=(i,n,tail='🌙',language='javascript')=>
  '~~~'+language+'\r\nconst '+zones[i]+n+' = "River";\r\n\tconst night = "晚'+tail+'";\n~~~';
const parts=zones.map((_,i)=>Array.from({length:512},(_,n)=>{
  const s=(i+n===0?'\ufeff':'')+fence(i,n)+'\r\n\r\nAfter '+n+'\n\n';
  return s+'p'.repeat(4096-Buffer.byteLength(s)-4)+'\r\n\r\n';
}).join(''));
const change=(input,i,n,old,updated)=>input.map((s,j)=>{
  if(i!==j)return s;
  const a=fence(i,n,...old);
  assert.ok(s.includes(a)&&s.indexOf(a)===s.lastIndexOf(a));
  return s.replace(a,fence(i,n,...updated));
});
const size=parts=>parts.reduce((n,s)=>n+Buffer.byteLength(s),2*gap);
assert.equal(size(parts),bytes);
export async function macGiBCode(exercise){
  const bands=sampleRegions(parts,[gap,gap]);
  await exercise(parts,async({p,key,save,history,open,disk,check})=>{
    const {pick,windows,report}=wheelTargets(p);
    const ready=()=>p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&
      !paper.hasAttribute('data-context-pending')&&paper.querySelector('.flow-run .code pre code'));
    const field=p.locator('.code.editing textarea');
    const select=async(i,limit,offset)=>{
      if(offset){
        await key.press('Escape');
        await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),offset/page);
      }
      await ready();
      const n=await pick(i===2?-1:1,limit,'.code pre code','const '+zones[i],'.syntax-string',640);
      const source=fence(i,n).replaceAll('\r\n','\n');
      assert.equal(await field.inputValue(),source);
      if(!i)await p.locator('.code.editing .fence-lines').click();
      assert.equal(await p.locator('.code.editing .fence-gutter').innerText().then(s=>s.trim()),'1\n2');
      assert.equal(await p.locator('.mac-code-layer .syntax-keyword').count(),2);
      await key.press('ArrowDown');await key.press('Meta+ArrowRight');
      await key.press('ArrowLeft');await key.press('ArrowLeft');
      assert.deepEqual(await field.evaluate(f=>[f===document.activeElement,f.selectionStart,f.selectionEnd]),
        [true,source.indexOf('🌙')+2,source.indexOf('🌙')+2]);
      return n;
    };
    const replay=async(before,after)=>{
      await check(parts,after);await history();await check(parts,before);
      await history(true);await check(parts,after);
    };
    await disk(parts);
    const h=await select(0,68);
    await key.insertText('光');
    const first=change(parts,0,h,[],['🌙光']);
    await replay(parts,first);
    const m=await select(1,331,bytes/2);
    await key.press('Backspace');
    const removed=change(first,1,m,[],['']);
    await replay(first,removed);
    await key.insertText('潮');
    const second=change(removed,1,m,[''],['潮']);
    await replay(removed,second);await disk(parts);
    const j=await select(2,377,bytes-4*page);
    await key.press('ArrowDown');
    assert.deepEqual(await p.locator('.fence-custom input').evaluate(e=>
      [e===document.activeElement,e.value,e.selectionStart,e.selectionEnd]),[true,'javascript',0,10]);
    await key.insertText('js');await key.press('ArrowUp');
    const third=change(second,2,j,[],['🌙','js']);
    await replay(second,third);
    const late=change(third,2,j,['🌙','js'],['🌙归','js']);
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
