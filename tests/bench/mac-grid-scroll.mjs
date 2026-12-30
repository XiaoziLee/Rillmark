// RILLMARK_MAC_GRID_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
// Reach all cells using the wheel, click coordinates and arrow keys alone.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {wheelTargets} from './mac-paragraph-scroll.mjs';

const row=(n,value='月🌙\\|光')=>'| 站点'+n+' | '+value+' | $x^2$ |';
const source='\ufeff| Index | Moon | Value |\r\n| --- | --- | --- |\n'+
  Array.from({length:3200},(_,i)=>{
    const s=row(i),ending=i%5?'\r\n':'\n';
    return s+' '.repeat(1024-Buffer.byteLength(s+ending))+ending;
  }).join('')+'\r\n留下的尾巴🌊\n\r';

export async function macGridScroll(exercise){
  await exercise(source,async({p,key,open,check,disk,save})=>{
    await p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&paper.querySelector('.table-fragment'));
    const {pick,report,windows}=wheelTargets(p);
    const reach=(dir,limit)=>pick(dir,limit,'.table-fragment tbody tr','站点','td:nth-child(2)');
    const ready=async(n,value='月🌙|光',caret)=>{
      await p.waitForFunction(()=>!flow.reading&&!pageBusy&&active?.fragmentCell?.input===document.activeElement);
      const actual=await p.evaluate(()=>{
        const el=document.activeElement,box=el.getBoundingClientRect(),pane=scrollPane.getBoundingClientRect();
        return [el.closest('tr').cells[0].textContent,+el.dataset.col,el.value,el.selectionStart,el.selectionEnd,
          box.top<pane.bottom&&box.bottom>pane.top];
      });
      assert.deepEqual(actual,['站点'+n,1,value,caret??actual[3],caret??actual[3],true]);
    };
    const target=await reach(1,284);
    await ready(target);
    for(let i=1;i<=18;i++){
      await key.press('ArrowDown');await ready(target+i,'月🌙|光',0);
    }
    const n=target+18;
    // Walk the label and cross the physical row in both directions.
    // Identical math in every last column makes the row check essential.
    const label='站点'+n;
    const index=async at=>{
      await p.waitForFunction(()=>!pageBusy&&!flow.reading);
      assert.deepEqual(await p.evaluate(()=>{
        const el=document.activeElement;
        return [el.value,+el.dataset.col,el.selectionStart,el.selectionEnd];
      }),[label,0,at,at]);
    };
    await key.press('ArrowLeft');await index(label.length);
    for(const c of label)await key.press('ArrowLeft');
    await index(0);await key.press('ArrowLeft');
    await p.waitForFunction(()=>!pageBusy&&!flow.reading);
    assert.deepEqual(await p.evaluate(()=>{
      const el=document.activeElement;
      return [el.closest('tr').cells[0].textContent,+el.dataset.col,el.value,el.selectionStart];
    }),['站点'+(n-1),2,'$x^2$',5]);
    await key.press('ArrowRight');await index(0);
    for(const c of label)await key.press('ArrowRight');
    await index(label.length);
    await key.press('ArrowRight');await ready(n,'月🌙|光',0);
    await check(source,source);
    await key.insertText('初');const a=source.replace(row(n),row(n,'初月🌙\\|光'));
    await ready(n,'初月🌙|光',1);await check(source,a);
    await key.press('Delete');const cut=a.replace(row(n,'初月🌙\\|光'),row(n,'初🌙\\|光'));
    await ready(n,'初🌙|光',1);await check(source,cut);
    await key.press('Meta+z');await ready(n,'初月🌙|光',1);await check(source,a);
    await key.press('Meta+Shift+z');await ready(n,'初🌙|光',1);await check(source,cut);
    await key.press('Escape');
    const m=await reach(1,542)-1;
    await key.press('ArrowUp');await ready(m,'月🌙|光',5);
    await key.insertText('末');const b=cut.replace(row(m),row(m,'月🌙\\|光末'));
    await check(source,b);await key.press('Escape');
    const j=await reach(-1,92)+1;
    await key.press('ArrowDown');await ready(j,'月🌙|光',0);
    await key.insertText('晨');const c=b.replace(row(j),row(j,'晨月🌙\\|光'));
    await check(source,c);await disk(source);
    const d=b.replace(row(j),row(j,'晨风月🌙\\|光'));
    await save('liveSavePages',async()=>{await key.insertText('风');await check(source,d)});
    await disk(c);await check(c,d);await ready(j,'晨风月🌙|光',2);
    await key.press('Meta+z');await ready(j,'晨月🌙|光',1);await check(c,c);
    await key.press('Meta+Shift+z');await ready(j,'晨风月🌙|光',2);await check(c,d);
    await save('liveSavePages');await disk(d);
    await open();await check(d,d);await disk(d);
    assert.ok(windows.size>=3);
    console.log(JSON.stringify({...report(),bytes:Buffer.byteLength(d),sha256:createHash('sha256').update(d).digest('hex')}));
  });
}
