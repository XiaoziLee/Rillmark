// RILLMARK_MAC_GIB_PROGRAM_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {sampleRegions} from '../helpers/mac-sample-regions.mjs';

// Each region contains a single 2 MiB program. The same-width physical
// records have different byte, UTF-16 and rendered character counts.
const bytes=2**30,region=2**21,page=65536,gap=(bytes-3*region)/2;
const zones=['spring','lake','sea'];
const id=n=>String(n).padStart(5,'0');
const eol=n=>n%3?'\r\n':'\n';
const pad=(text,end)=>text+'.'.repeat(64-Buffer.byteLength(text+end))+end;
const row=(i,n)=>pad('const x'+id(n)+' = "'+zones[i]+id(n)+'🌙"; // ',eol(n));
const parts=zones.map((_,i)=>{
  const head=pad((i?'':'\ufeff')+'~~~javascript\r\n// ','\r\n');
  const code=Array.from({length:region/64-2},(_,j)=>row(i,j+1)).join('');
  const result=head+code+pad('~~~\r\n\r\nAfter ','\r\n\r\n');
  assert.equal(Buffer.byteLength(result),region);
  return result;
});
function change(input,i,before,after){
  return input.map((s,j)=>{
    if(i!==j)return s;
    assert.ok(s.includes(before)&&s.indexOf(before)===s.lastIndexOf(before));
    return s.replace(before,after);
  });
}

export async function macGiBProgram(exercise){
  const bands=sampleRegions(parts,[gap,gap]);
  await exercise(parts,async({p,key,save,history,open,disk,check})=>{
    const windows=new Set(),targets=[],shifts=[];
    const ready=()=>p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&
      !paper.hasAttribute('data-context-pending')&&paper.querySelector('.code-fragment pre code'));
    let steps=0;
    async function select(i,limit,offset=0){
      if(offset){
        await key.press('Escape');
        await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),offset/page);
      }
      await ready();
      const direction=i===2?-1:1;
      await p.locator('#scroll').hover();
      for(let j=0;j<500;j++){
        await p.mouse.wheel(0,direction*595);steps++;
        const {first,hit}=await p.evaluate(async({direction,limit,zone})=>{
          await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
          const box=scrollPane.getBoundingClientRect(),first=flow.store.pieces[0].page;
          if(flow.reading||pageBusy||paper.hasAttribute('data-context-pending'))return {first};
          for(const code of paper.querySelectorAll('.code-fragment pre>code')){
            // Exercise the last physical row before a fragment boundary.
            const node=Array.from(code.querySelectorAll('.syntax-string')).at(-1);
            if(!node||!node.textContent.startsWith('"'+zone))continue;
            const n=parseInt(node.textContent.slice(zone.length+1),10);
            if((n-limit)*direction<0)continue;
            const r=document.createRange(),at=node.textContent.length-1;
            r.setStart(node.firstChild,at);r.setEnd(node.firstChild,at+1);
            const rect=r.getBoundingClientRect();
            if(rect.top<box.top+44||rect.bottom>box.bottom-60)continue;
            // Click the final quote. Compare the same full token before
            // and after activation, including the emoji's taller ink box.
            return {first,hit:{x:rect.left+1,y:rect.top+rect.height/2,n,top:node.getBoundingClientRect().top}};
          }
          return {first};
        },{direction,limit,zone:zones[i]});
        windows.add(first);
        if(!hit)continue;
        await p.mouse.click(hit.x,hit.y);
        const {n}=hit,label=zones[i]+id(n)+'🌙';
        const where=()=>p.evaluate(()=>{
          const f=active?.field;
          if(!f||document.activeElement!==f)return;
          const token=active.node.querySelectorAll('.mac-code-layer .syntax-string');
          return {prefix:f.value.slice(0,f.selectionStart).split('\n').at(-1),
            y:Array.from(token).at(-1)?.getBoundingClientRect().top,part:!!active.block.literal};
        });
        const start=await where();
        assert.equal(start?.prefix,'const x'+id(n)+' = "'+label);
        assert.equal(start.part,true);
        shifts.push(Math.abs(start.y-hit.top));
        assert.ok(shifts.at(-1)<1,JSON.stringify({i,hit,start}));
        await key.press('ArrowDown');
        assert.equal((await where())?.prefix,'const x'+id(n+1)+' = "'+zones[i]+id(n+1)+'🌙');
        await key.press('ArrowUp');
        assert.equal((await where())?.prefix,start.prefix);
        targets.push(n);
        return n;
      }
      throw Error('Did not reach '+zones[i]+limit+' after '+steps+' wheel steps');
    }
    async function replay(before,after){
      await check(parts,after);await history();await check(parts,before);
      await history(true);await check(parts,after);
    }
    await disk(parts);
    const h=await select(0,2535);
    await key.insertText('光');
    const first=change(parts,0,row(0,h),row(0,h).replace('🌙','🌙光'));
    await replay(parts,first);
    const m=await select(1,18900,bytes/2);
    await key.press('Backspace');
    const second=change(first,1,row(1,m),row(1,m).replace('🌙',''));
    await replay(first,second);await disk(parts);
    const j=await select(2,28130,bytes-2*page);
    await key.press('Meta+ArrowRight');await key.press('Delete');
    const joined=row(2,j).trimEnd()+row(2,j+1);
    const third=change(second,2,row(2,j)+row(2,j+1),joined);
    await replay(second,third);
    const late=change(third,2,joined,row(2,j).trimEnd()+'归'+row(2,j+1));
    await save('liveSavePages',async()=>{
      await key.insertText('归');await check(parts,late);
    });
    await disk(third);await check(third,late);
    await history();await check(third,third);await history(true);await check(third,late);
    await save('liveSavePages');await disk(late);await check(late,late);
    await open();await ready();await disk(late);await check(late,late);
    assert.ok(windows.size>=6);
    console.log(JSON.stringify({bytes,steps,windows:[...windows],targets,shifts,comparisons:bands.comparisons}));
  },bands);
}
