// RILLMARK_MAC_EQUATION_LINE_ONLY=1. Repeated expressions have one
// visible identifying word each. The oracle never uses a DOM source offset.
import assert from 'node:assert/strict';

import {manuscript} from './mac-manuscript.mjs';
const page=65536,size=100*2**20,region=8*page;
const fraction=String.raw`\frac{1}{\sqrt{x+1}}`;
const tight=process.env.RILLMARK_PAREN_LINE==='1';
const left=tight?'\\(':' $',right=tight?'\\)，记录潮位。👩🏽‍💻':'$ 记录潮位。👩🏽‍💻 ';
const pictures=process.env.RILLMARK_EQUATION_PICTURES==='1';
const count=pictures?4200:7000;
const picture=(n,alt='日出')=>'!['+alt+'](dawn.png "Gauge '+n+'") ';
const phrase=(n,body=fraction)=>(pictures?picture(n):'')+'观测'+n+left+body+right;
const first='\ufeff'+Array.from({length:count},(_,n)=>phrase(n)).join('');
const bands=manuscript(first),base=bands.init.parts[0];
assert.ok(Buffer.byteLength(first)>6*page);
export async function macEquationLine(exercise){
  if(process.env.RILLMARK_EQUATION_SEAMS==='1'){
    const {macEquationSeams}=await import('./mac-equation-seams.mjs');
    return macEquationSeams(exercise,bands);
  }
  await exercise(base,async({p,key,save,history,open,disk,check})=>{
    if(pictures)await p.evaluate(()=>{
      const original=ipc.postMessage;
      const canvas=document.createElement('canvas');canvas.width=24;canvas.height=18;
      const data=canvas.toDataURL();
      ipc.postMessage=raw=>{
        const m=JSON.parse(raw);
        if(m.op==='image'&&m.path==='dawn.png')queueMicrotask(()=>receiveImage(m.path,data));
        else original(raw);
      };
      receiveImage('dawn.png',data);
    });
    const ready=()=>p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&
      !paper.hasAttribute('data-context-pending')&&paper.querySelector('.flow-run mfrac'));
    const selected=async number=>assert.deepEqual(await p.evaluate(({n,left})=>{
      const f=active?.field;
      if(!f)return [];
      return [f===document.activeElement,f.value.slice(f.selectionStart,f.selectionEnd),
        f.value.slice(0,f.selectionStart).endsWith('观测'+n+left)];
    },{n:number,left}),[true,fraction,true]);
    const picks=[];
    let wheels=0;
    const pick=async direction=>{
      await p.locator('#scroll').hover();
      for(let i=0;i<12;i++){
        await p.mouse.wheel(0,direction*570);wheels++;
        const hit=await p.evaluate(async()=>{
          await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
          if(flow.reading||pageBusy||paper.hasAttribute('data-context-pending'))return;
          const pane=scrollPane.getBoundingClientRect();
          for(const strip of paper.querySelectorAll('.flow-run p .mac-math-strip')){
            const label=strip.previousSibling?.textContent.match(/观测(\d+) ?$/u);
            const r=strip.querySelector('mfrac')?.getBoundingClientRect();
            if(!label||!r||r.top<pane.top+100||r.bottom>pane.bottom-80)continue;
            return {n:Number(label[1]),x:r.left+r.width/2,y:r.top+r.height/2};
          }
        });
        if(i<5||!hit)continue;
        await p.mouse.click(hit.x,hit.y);
        await selected(hit.n);picks.push(hit.n);return hit.n;
      }
      throw Error('no labelled fraction in the reading window');
    };
    const change=(text,n,tex)=>{
      const label=phrase(n);
      assert.ok(text.includes(label)&&text.indexOf(label)===text.lastIndexOf(label));
      return text.replace(label,()=>phrase(n,tex));
    };
    await ready();await disk(base);
    if(pictures){
      const first=await p.evaluate(()=>[blocks[0].end,paper.querySelector('.flow-run img')?.naturalWidth]);
      assert.ok(first[0]<950&&first[1]===24,JSON.stringify(first));
    }
    const n=await pick(1);
    await key.insertText('y^3');
    const a=change(base,n,'y^3');
    await check(base,a);await history();await check(base,base);await selected(n);
    await history(true);await check(base,a);await key.press('Escape');
    await p.evaluate(()=>flow.jump({page:4,offset:12000},undefined,false));
    await ready();
    const m=await pick(-1);
    assert.ok(m>n+1000);
    await key.press('Backspace');await check(base,change(a,m,''));
    await history();await check(base,a);await selected(m);
    await key.insertText('z^2');
    const b=change(a,m,'z^2'),late=change(a,m,'z^');
    await check(base,b);await disk(base);
    await save('liveSavePages',async()=>{
      await key.press('Backspace');await check(base,late);
    });
    await disk(b);await check(b,late);
    await history();await check(b,b);
    await history(true);await check(b,late);
    await history();await check(b,b);
    await history();await check(b,a);await disk(b);
    await save('liveSavePages');await disk(a);await check(a,a);
    await history(true);await check(a,b);await disk(a);
    await save('liveSavePages');await disk(b);await check(b,b);
    await open();await ready();await disk(b);await check(b,b);
    let final=b;
    if(pictures){
      // Use an independent visible gauge number and image title to find the
      // caption after re-opening. No source offset comes from the editor.
      const gauge=await pick(1);
      const photo=p.locator('.inline-sheet img[title="Gauge '+gauge+'"]');
      await photo.click();
      const marker=picture(gauge);
      assert.equal(b.indexOf(marker),b.lastIndexOf(marker));
      assert.ok(b.includes(marker));
      assert.deepEqual(await p.evaluate(()=>{
        const f=active.field;
        return [f.value.slice(f.selectionStart,f.selectionEnd),f.value.slice(f.selectionEnd,f.selectionEnd+24)];
      }),['日出',b.slice(b.indexOf(marker)+4,b.indexOf(marker)+28)]);
      await key.press('Backspace');
      const removed=b.replace(marker,()=>picture(gauge,''));
      await check(b,removed);await history();await check(b,b);
      await history(true);await check(b,removed);
      await key.insertText('朝霞🌅');
      final=b.replace(marker,()=>picture(gauge,'朝霞🌅'));
      await check(b,final);await disk(b);
      await save('liveSavePages');await disk(final);
      await open();await ready();await check(final,final);await disk(final);
    }
    console.log(JSON.stringify({bytes:size,finalBytes:size+Buffer.byteLength(final)-region,
      lineBytes:Buffer.byteLength(first),equations:count,tight,pictures,wheels,picks,comparisons:bands.comparisons}));
  },bands);
}
