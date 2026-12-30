// Set RILLMARK_REFERENCE_GIB=1 to exercise 1 GiB instead of 100 MiB. Only the final
// page holds the shared definition. Compare the entire file after saves.
import assert from 'node:assert/strict';
import {manuscript} from './mac-manuscript.mjs';
import {wheelTargets} from './mac-paragraph-scroll.mjs';

const line=(n,label='潮位')=>'观测'+n+' 🌊 \\*晨\\* &amp; [**'+label+'**][bay] \\(\\frac{\\lambda_\\pm}{2}\\) 船';
const first='\ufeff'+Array.from({length:680},(_,n)=>line(n)+'\r\n\r\n').join('');
const last='尾页\r保留🌙\r\n\r\n[bay]: #Harbor "Tides"\r\n\r\n## Harbor\r\n\r\n';
const mib=process.env.RILLMARK_REFERENCE_GIB==='1'?1024:100;
const bands=manuscript(first,last,mib),base=bands.init.parts[0];

// Count page bodies separately from native scans. Stop the clock on
// the first rendered link even while the wheel is still moving.
bands.measureOpen=()=>{
  window.measureOpen=msg=>{
    const start=performance.now();
    const stats={indexed:!!msg.referenceIndex,windows:0,pages:0,scans:0};
    window.measureRead=({op,count})=>{
      if(op==='readWindow'){stats.windows++;stats.pages+=count}
      if(op==='readReferences')stats.scans++;
    };
    window.firstLink=new Promise(resolve=>{
      const observer=new MutationObserver(()=>{
        if(!paper.querySelector('a[data-heading="Harbor"],.inline-sheet a'))return;
        observer.disconnect();window.measureRead=null;
        resolve({...stats,ms:Math.round(performance.now()-start)});
      });
      observer.observe(paper,{childList:true,subtree:true});
    });
  };
};

export async function macDistantReferences(exercise){
  await exercise(base,async({p,key,history,check,save,disk,open})=>{
    const profile=async label=>{
      const stats=await p.evaluate(()=>firstLink);
      console.log(label,stats);
      if(stats.indexed){
        assert.ok(stats.scans>0&&stats.scans<=Math.ceil(mib*16/127)+1);
        assert.ok(stats.pages<=8,'sparse reference lookup must not stream the manuscript through WebKit');
      }
    };
    const ready=()=>p.waitForFunction(()=>state.large&&!pageBusy&&!flow.reading&&
      !paper.hasAttribute('data-context-pending')&&paper.querySelector('.flow-run mfrac'));
    const link=p.locator('.inline-sheet a');
    const waitLink=async text=>{
      await link.waitFor();
      assert.equal(await link.locator('strong').textContent(),text);
      assert.equal(await link.textContent(),'**'+text+'**');
      assert.equal(await p.locator('.inline-sheet mfrac').count(),1);
      assert.ok((await p.locator('.inline-sheet').textContent()).includes('*晨* &'));
    };
    await ready();await disk(base);
    const {pick,report}=wheelTargets(p);
    const n=await pick(1,150,'p','观测','strong');
    const cursor=await p.evaluate(()=>{
      const f=active.field;
      window.firstField=f;
      window.firstFrac=paper.querySelector('.inline-sheet mfrac');
      return f.selectionStart-f.value.indexOf('潮位');
    });
    assert.ok(cursor>=0&&cursor<=2);
    const label='潮位'.slice(0,cursor)+'高'+'潮位'.slice(cursor);
    const a=base.replace(line(n),line(n,label));
    await key.insertText('高');await check(base,a);
    await waitLink(label);
    await profile('first link');
    assert.ok(await p.evaluate(()=>firstField===active.field&&firstField===document.activeElement&&firstFrac.isConnected));
    await key.press('Escape');
    const m=await pick(-1,n-70,'p','观测','strong');
    assert.notEqual(m,n);
    await waitLink('潮位');
    await p.evaluate(()=>{
      const f=active.field,i=f.value.indexOf('潮位');
      f.setSelectionRange(i,i+2,'backward');
    });
    await key.press('Backspace');
    const deleted=a.replace(line(m),line(m,''));
    await check(base,deleted);
    await history();await check(base,a);
    await history(true);await check(base,deleted);
    await history();await check(base,a);
    await key.insertText('水深');
    const b=a.replace(line(m),line(m,'水深'));
    const late=a.replace(line(m),line(m,'水'));
    await check(base,b);await disk(base);
    await save('liveSavePages',async()=>{
      await key.press('Backspace');await check(base,late);
    });
    await disk(b);await check(b,late);
    await history();await check(b,b);
    await history(true);await check(b,late);
    await save('liveSavePages');await disk(late);await check(late,late);
    await open();await ready();await disk(late);await check(late,late);
    await p.locator('#paper a[data-heading="Harbor"]').first().waitFor();
    await profile('after reopen');
    assert.ok(await p.evaluate(()=>paper.querySelectorAll('a[data-heading="Harbor"]').length>1));
    console.log({bytes:mib*2**20,comparisons:bands.comparisons,...report()});
  },bands);
}
