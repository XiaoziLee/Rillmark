// RILLMARK_MAC_GIB_AWAY_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {wheelTargets} from './mac-paragraph-scroll.mjs';
import {sampleRegions} from '../helpers/mac-sample-regions.mjs';

const bytes=2**30,gap=(bytes-3*2**21)/2;
const names=['山谷','水面','河口'];
const title=(i,n)=>'### '+names[i]+n+' 上游🌙';
const parts=names.map((_,i)=>Array.from({length:512},(_,n)=>{
  const s=(i===0&&n===0?'\ufeff':'')+title(i,n)+'\r\n\r\n> 雨停 '+n+'\n\n';
  const row='柳枝落在水面 '+n+' 🌱\r\n\r\n';
  const tail=4096-Buffer.byteLength(s)-4;
  const count=Math.floor(tail/Buffer.byteLength(row));
  return s+row.repeat(count)+'p'.repeat(tail-Buffer.byteLength(row)*count)+'\r\n\r\n';
}).join(''));

export async function macGiBAway(exercise){
  const bands=sampleRegions(parts,[gap,gap]);
  await exercise(parts,async({p,key,save,history,open,disk,check})=>{
    const {pick,report}=wheelTargets(p);
    const ready=()=>p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&
      !paper.hasAttribute('data-context-pending')&&paper.querySelector('.flow-run h3'));
    await ready();await disk(parts);
    await p.evaluate(()=>flow.jump({page:8192,offset:0},undefined,false));
    await ready();
    const n=await pick(1,259,'h3',names[1]);
    const anchor=title(1,n);
    const edited=word=>parts.map((s,i)=>i===1?s.replace(anchor,anchor+word):s);
    await key.press('Meta+ArrowRight');
    await key.insertText('新');await check(parts,edited('新'));
    const windows=new Set();
    let scrolls=0;
    const away=async()=>{
      await p.locator('#scroll').hover();
      for(let i=0;i<290;i++){
        await p.mouse.wheel(0,700);scrolls++;
        const [page,ok]=await p.evaluate(async()=>{
          await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          return [flow.store.pieces[0].page,!flow.reading&&!active&&document.activeElement===flow.parkedField&&
            !paper.hasAttribute('data-context-pending')];
        });
        windows.add(page);
        if(ok&&i>=11)return;
      }
      assert.fail('did not evict the original field');
    };
    const read=()=>p.evaluate(()=>{
      const view=scrollPane.getBoundingClientRect();
      const row=blocks.find(b=>b.node.getBoundingClientRect().bottom>view.top);
      return [row.node.textContent,Math.round(row.node.getBoundingClientRect().top-view.top)];
    });
    await away();
    await key.press('Backspace');await check(parts,parts);
    await history();await check(parts,edited('新'));
    await away();
    await key.press('Meta+z');await key.insertText('晨雾🌱');
    const snapshot=edited('晨雾🌱');
    await check(parts,snapshot);await disk(parts);
    await away();
    const before=await read();
    await save('liveSavePages');
    await p.waitForFunction(()=>!flow.reading&&!paper.hasAttribute('data-context-pending'));
    assert.deepEqual(await p.evaluate(()=>[!!active,flow.parkedField===document.activeElement,dirty]),[false,true,false]);
    const after=await read();
    assert.equal(after[0],before[0]);assert.ok(Math.abs(after[1]-before[1])<=2,JSON.stringify({before,after}));
    await disk(snapshot);await check(snapshot,snapshot);
    await key.insertText('，晴');const first=edited('晨雾🌱，晴');
    await check(snapshot,first);await away();
    await save('finishLiveSave',async()=>{
      assert.ok(await p.evaluate(()=>pageBusy&&document.activeElement.id==='mac-save-input'));
      await key.insertText('。');
    });
    const last=edited('晨雾🌱，晴。');
    await check(first,last);await disk(first);
    await history();await check(first,first);await history(true);await check(first,last);
    await save('liveSavePages');await disk(last);await check(last,last);
    await open();await ready();await check(last,last);await disk(last);
    console.log(JSON.stringify({bytes,scrolls,scrollWindows:[...windows],...report(),comparisons:bands.comparisons,before,after}));
  },bands);
}
