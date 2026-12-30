// RILLMARK_MAC_GIB_GRID_AWAY_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {wheelTargets} from './mac-paragraph-scroll.mjs';
import {sampleRegions} from '../helpers/mac-sample-regions.mjs';
import {gridFixture} from './mac-gib-grid.mjs';

export async function macGiBGridAway(exercise){
  const {parts,size,page,gap,change}=gridFixture;
  const bands=sampleRegions(parts,[gap,gap]);
  await exercise(parts,async({p,key,save,disk,check,open})=>{
    const {pick,report}=wheelTargets(p),windows=new Set();
    let scrolls=0;
    const locate=async()=>{
      await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),size/2/page);
      await p.waitForFunction(()=>!flow.reading&&!pageBusy&&!paper.hasAttribute('data-context-pending')&&
        paper.querySelector('.table-fragment'));
    };
    const row=()=>p.evaluate(()=>{
      const view=scrollPane.getBoundingClientRect();
      const tr=[...paper.querySelectorAll('.flow-run:not(.parked-field) tbody tr')].find(el=>{
        const r=el.getBoundingClientRect();
        return r.top>=view.top&&r.bottom<view.bottom;
      });
      if(tr)return [tr.cells[0].textContent,Math.round(tr.getBoundingClientRect().top-view.top)];
    });
    const away=async direction=>{
      await p.locator('#scroll').hover();
      await p.evaluate(()=>{window.cellOwner=document.activeElement});
      for(let i=0;i<100;i++){
        await p.mouse.wheel(0,620*direction);scrolls++;
        const [first,ok]=await p.evaluate(async()=>{
          await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
          return [flow.store.pieces[0].page,!flow.reading&&!active&&cellOwner===document.activeElement&&
            cellOwner===flow.parkedField&&!paper.hasAttribute('data-context-pending')];
        });
        windows.add(first);
        if(ok&&i>8&&await row())return;
      }
      assert.fail('The original cell did not leave the disk viewport');
    };
    await disk(parts);await locate();
    const start=Number(process.env.RILLMARK_GRID_START??1240);
    const n=await pick(1,start,'.table-fragment tbody tr','B','td:nth-child(2)');
    const verify=async text=>{
      await p.waitForFunction(()=>!flow.reading&&!pageBusy&&active?.fragmentCell?.input===document.activeElement);
      assert.deepEqual(await p.evaluate(()=>{
        const t=document.activeElement;
        return [t.closest('tr').cells[0].textContent,t.value,t.dataset.col];
      }),['B'+n,text,'1']);
    };
    const replaced=value=>change(parts,1,n,value.replace('|','\\|'));
    await verify('月🌙|光');
    await key.press('Meta+e');await away(1);
    await key.insertText('雨🌱|山川');await verify('雨🌱|山川');
    const saved=replaced('雨🌱|山川');
    await check(parts,saved);await away(-1);
    await key.press('Backspace');await verify('雨🌱|山');await check(parts,replaced('雨🌱|山'));
    await away(1);await key.press('Meta+z');await verify('雨🌱|山川');await check(parts,saved);
    await away(1);
    const before=await row();
    await save('liveSavePages');
    await p.waitForFunction(()=>!flow.reading&&!paper.hasAttribute('data-context-pending'));
    const after=await row();
    assert.equal(await p.evaluate(()=>!!flow.parkedField&&flow.parkedField===document.activeElement&&!dirty),true);
    assert.ok(after&&after[0]===before[0]&&Math.abs(after[1]-before[1])<=2,JSON.stringify({before,after}));
    await disk(saved);await check(saved,saved);
    await key.insertText('溪');await verify('雨🌱|山川溪');
    const next=replaced('雨🌱|山川溪'),last=replaced('雨🌱|山川溪。');
    await check(saved,next);await away(-1);
    await save('finishLiveSave',async()=>{
      assert.equal(await p.evaluate(()=>document.activeElement.id),'mac-save-input');
      await key.insertText('。');
    });
    await verify('雨🌱|山川溪。');await disk(next);await check(next,last);
    await key.press('Meta+z');await verify('雨🌱|山川溪');await check(next,next);
    await key.press('Meta+Shift+z');await verify('雨🌱|山川溪。');await check(next,last);
    await save('liveSavePages');await disk(last);
    await open();await disk(last);await check(last,last);
    console.log(JSON.stringify({...report(),scrolls,windows:[...windows],before,after,comparisons:bands.comparisons}));
  },bands);
}
