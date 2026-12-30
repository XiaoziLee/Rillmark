// RILLMARK_MAC_GIB_THUMB_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {wheelTargets} from './mac-paragraph-scroll.mjs';
import {sampleRegions} from '../helpers/mac-sample-regions.mjs';
import {gridFixture} from './mac-gib-grid.mjs';

export async function macGiBThumb(exercise){
  const {parts,size,page,gap,change}=gridFixture;
  const bands=sampleRegions(parts,[gap,gap]);
  await exercise(parts,async({p,key,save,disk,check,open})=>{
    const {pick,report}=wheelTargets(p),trips=[];
    const frame=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    const settle=async()=>{
      await frame();
      await p.waitForFunction(()=>!flow.reading&&!pageBusy&&!paper.hasAttribute('data-context-pending'));
      await frame();
    };
    const read=()=>p.evaluate(()=>{
      const v=scrollPane.getBoundingClientRect();
      const first=[...paper.querySelectorAll('.flow-run:not(.parked-field) tbody tr')].find(el=>{
        const r=el.getBoundingClientRect();
        return r.top>=v.top&&r.bottom<=v.bottom;
      });
      const t=active?.fragmentCell?.input;
      return {top:scrollPane.scrollTop,span:scrollPane.scrollHeight-scrollPane.clientHeight,
        first:first?.cells[0].textContent,dy:first?.getBoundingClientRect().top-v.top,
        cell:t&&[t===document.activeElement,t.closest('tr').cells[0].textContent,t.value,
          t.selectionStart,t.selectionEnd,t.selectionDirection]};
    });
    const trip=async(end,ratio,expected)=>{
      await settle();
      const before=await read();
      assert.ok(before.first?.startsWith('B'),JSON.stringify(before));
      if(expected)assert.deepEqual(before.cell?.slice(0,3),[true,'B'+n,expected]);
      else assert.ok(!before.cell);
      await p.evaluate(end=>{scrollPane.scrollTop=end?scrollPane.scrollHeight:0},end);
      await settle();
      const far=await read();
      assert.ok(far.first?.startsWith(end?'C':'A'),JSON.stringify(far));
      if(expected)assert.ok(await p.evaluate(()=>!active&&flow.parkedField===document.activeElement));
      const target=ratio?Math.round(before.top*far.span/before.span):before.top;
      await p.evaluate(top=>{scrollPane.scrollTop=top},target);
      await settle();
      const after=await read(),why=JSON.stringify({before,far,after});
      assert.equal(after.first,before.first,why);
      assert.ok(Math.abs(after.dy-before.dy)<=2,why);
      assert.deepEqual(after.cell,before.cell,why);
      trips.push([before.first,far.first,after.first,after.dy-before.dy]);
    };
    await disk(parts);
    await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),size/2/page);
    await settle();
    const n=await pick(1,Number(process.env.RILLMARK_GRID_START??1240),'.table-fragment tbody tr','B','td:nth-child(2)');
    const replace=value=>change(parts,1,n,value.replace('|','\\|'));
    await key.press('Meta+e');
    await trip(false,false,'月🌙|光');await trip(true,true,'月🌙|光');
    await key.insertText('溪🌱|水');const edited=replace('溪🌱|水');
    await check(parts,edited);await trip(true,false,'溪🌱|水');
    await key.press('Backspace');await check(parts,replace('溪🌱|'));
    await trip(false,true,'溪🌱|');
    await key.press('Meta+z');await check(parts,edited);
    await key.press('Meta+Shift+z');await check(parts,replace('溪🌱|'));
    await key.press('Meta+z');await check(parts,edited);
    await save('finishLiveSave',async()=>{await key.insertText('。')});
    const last=replace('溪🌱|水。');
    await disk(edited);await check(edited,last);
    await save('liveSavePages');await disk(last);await check(last,last);
    await key.press('Escape');
    await trip(true,true);await trip(false,false);
    await open();await disk(last);await check(last,last);
    console.log(JSON.stringify({...report(),trips,comparisons:bands.comparisons}));
  },bands);
}
