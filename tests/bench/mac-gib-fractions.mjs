// RILLMARK_MAC_GIB_FRACTIONS_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {wheelTargets} from './mac-paragraph-scroll.mjs';
import {sampleRegions} from '../helpers/mac-sample-regions.mjs';

const bytes=2**30,region=2**21,page=65536,gap=(bytes-3*region)/2;
const zones=['岸边','河心','海口'];
const original=String.raw`\frac{1}{\sqrt{x+1}}`;
const line=(i,n,body=original,lead='')=>{
  const [left,right]=i===1?['\\(','\\)']:['$','$'];
  return lead+zones[i]+n+' 测量🌙 '+left+original+right+'，再算 '+left+body+right+'。';
};
const parts=zones.map((_,i)=>Array.from({length:512},(_,n)=>{
  const s=(i+n===0?'\ufeff':'')+line(i,n)+(n%3?'\r\n\r\n':'\n\n');
  return s+'p'.repeat(4096-Buffer.byteLength(s)-4)+'\r\n\r\n';
}).join(''));
const lead='🌊潮';
function replace(base,i,n,tex){
  const src=line(i,n);
  assert.equal(base[i].split(src).length,2);
  return base.map((part,j)=>i===j?part.replace(src,()=>line(i,n,tex,lead)):part);
}

export async function macGiBFractions(exercise){
  const bands=sampleRegions(parts,[gap,gap]);
  await exercise(parts,async({p,key,save,history,open,disk,check})=>{
    const {pick,report,windows}=wheelTargets(p);
    const ready=()=>p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&
      !paper.hasAttribute('data-context-pending')&&paper.querySelector('.flow-run p'));
    const sheet=p.locator('.inline-sheet');
    const focus=async(i,n)=>{
      const text=line(i,n,original,lead);
      assert.deepEqual(await p.evaluate(()=>{
        const f=active.field;
        return [f===document.activeElement,f.value,f.selectionStart,f.value.slice(f.selectionStart,f.selectionEnd)];
      }),[true,text,text.lastIndexOf(original),original]);
    };
    let current=parts,late;
    const changed=[];
    await disk(parts);
    for(const [i,offset,limit] of [[0,0,68],[1,bytes/2,332],[2,bytes-8*page,304]]){
      if(i){
        await key.press('Escape');
        await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),offset/page);
      }
      await ready();
      const n=await pick(i===2?-1:1,limit,'p',zones[i],null,640);
      await key.press('Meta+ArrowLeft');
      const before=current,withText=body=>replace(before,i,n,body);
      assert.equal(await p.locator('textarea').inputValue(),line(i,n));
      await p.evaluate(()=>{window.live=[...active.node.querySelectorAll('.inline-sheet mfrac')]});
      await key.insertText(lead);
      const prose=withText(original);
      await check(parts,prose);
      assert.ok(await p.evaluate(()=>live.length===2&&live.every((m,i)=>
        m===active.node.querySelectorAll('.inline-sheet mfrac')[i])));
      await sheet.locator('mfrac').nth(1).click();
      await focus(i,n);
      await key.press('Backspace');await check(parts,withText(''));
      await history();await check(parts,prose);await focus(i,n);
      await history(true);await check(parts,withText(''));
      await history();await check(parts,prose);await focus(i,n);
      const tex='\\frac{f^{('+(i+2)+')}(x)}{n!}';
      await key.insertText(tex);
      current=withText(tex);
      await check(parts,current);
      assert.equal(await p.locator('.inline-preview .rm-frac-power').count(),1);
      await history();await check(parts,prose);await focus(i,n);
      await history(true);await check(parts,current);
      changed.push({i,n,tex});
      if(i===2)late=withText(tex.slice(0,-1));
    }
    await disk(parts);
    await save('liveSavePages',async()=>{
      await key.press('Backspace');await check(parts,late);
    });
    await disk(current);await check(current,late);
    await history();await check(current,current);
    await history(true);await check(current,late);
    await history();await check(current,current);
    const {n,tex}=changed.at(-1),last=line(2,n,tex,lead);
    const done=current.map((s,j)=>j===2?s.replace(last,()=>last+'已核对'):s);
    await key.press('Meta+ArrowRight');await key.insertText('已核对');
    await check(current,done);
    await save('liveSavePages');await disk(done);await check(done,done);
    await history();await check(done,current);await history(true);await check(done,done);
    await open();await ready();await check(done,done);await disk(done);
    // Locate each changed paragraph by independently counting its disk bytes.
    for(const {i,n,tex} of changed){
      const raw=done[i],prefix=raw.slice(0,raw.indexOf(line(i,n,tex,lead)));
      const start=i*gap+done.slice(0,i).reduce((n,s)=>n+Buffer.byteLength(s),0)+Buffer.byteLength(prefix);
      const tail=Buffer.from(prefix).subarray(Buffer.byteLength(prefix)-start%page);
      const offset=tail.toString().replace(/^\ufeff/,'').replace(/\r\n?/g,'\n').length;
      const pt={page:Math.floor(start/page),offset};
      await p.evaluate(pt=>flow.jump(pt,pt,false),pt);await ready();
      const target=p.locator('.flow-run p').filter({hasText:lead+zones[i]+n+' '});
      await target.locator('.rm-frac-power').waitFor({state:'attached'});
      assert.deepEqual(await target.locator('mfrac').evaluateAll(async nodes=>{
        await document.fonts.ready;
        return nodes.map(m=>{
          const r=m.getBoundingClientRect();
          return [r.width>0&&r.height>0,!!m.querySelector('msqrt'),
            m.querySelector('.rm-frac-power')?.textContent??null];
        });
      }),[[true,true,null],[true,false,'f('+(i+2)+')']]);
      assert.equal(await target.locator('[data-tex],[data-tex-issue]').count(),0);
    }
    assert.ok(windows.size>=6,JSON.stringify(report()));
    console.log(JSON.stringify({...report(),bytes,comparisons:bands.comparisons}));
  },bands);
}
