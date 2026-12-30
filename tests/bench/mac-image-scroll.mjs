// RILLMARK_MAC_PICTURES_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {manuscript} from './mac-manuscript.mjs';
import {wheelTargets} from './mac-paragraph-scroll.mjs';

const image=(alt='潮水')=>'!['+alt+'](./潮水.png)';
const line=(n,word='潮水',alt='潮水',second=true)=>
  '观测'+n+' 🫧 '+image()+'**'+word+'**，$\\frac{1}{2}$ '+(second?image(alt):'')+' 末行。';
const source=Array.from({length:255},(_,n)=>{
  const start=(n?'':'\ufeff')+line(n)+'\r\n\r\n';
  return start+'i'.repeat(2048-Buffer.byteLength(start)-4)+'\r\n\r\n';
}).join('');
export async function macImageScroll(exercise){
  const bands=manuscript(source),base=bands.init.parts[0];
  await exercise(base,async({p,key,history,open,save,check,disk})=>{
    await p.evaluate(()=>{
      const original=ipc.postMessage;
      const c=document.createElement('canvas');c.width=32;c.height=22;
      const data=c.toDataURL();
      ipc.postMessage=raw=>{
        const m=JSON.parse(raw);
        if(m.op==='image'&&m.path==='./潮水.png')queueMicrotask(()=>receiveImage(m.path,data));
        else original(raw);
      };
      receiveImage('./潮水.png',data);
    });
    const ready=()=>p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&
      !paper.hasAttribute('data-context-pending')&&paper.querySelector('.flow-run img')?.naturalWidth===32);
    const {pick,report,windows}=wheelTargets(p);
    const images=p.locator('.inline-sheet img');
    const enter=async(direction,limit)=>{
      const n=await pick(direction,limit,'p','观测','strong');
      const pos=line(n).indexOf('**潮水')+3;
      assert.deepEqual(await p.evaluate(()=>{
        const f=active.field;
        return [f.selectionStart,f.selectionEnd,!!active.node.querySelector('.inline-sheet mfrac')];
      }),[pos,pos,true]);
      assert.equal(await images.count(),2);
      return n;
    };
    await ready();await disk(base);
    const n=await enter(1,68);
    await key.insertText('🌙');
    const a=base.replace(line(n),()=>line(n,'潮🌙水'));
    await check(base,a);await history();await check(base,base);
    await history(true);await check(base,a);await key.press('Escape');
    const m=await enter(1,170);
    await images.nth(1).click();
    assert.deepEqual(await p.evaluate(()=>{
      const f=active.field;
      return [f.selectionStart,f.value.slice(f.selectionStart,f.selectionEnd)];
    }),[line(m).lastIndexOf('![')+2,'潮水']);
    await key.press('Backspace');
    await check(base,a.replace(line(m),()=>line(m,'潮水','')));
    await history();await check(base,a);
    await key.insertText('秋潮');
    const b=a.replace(line(m),()=>line(m,'潮水','秋潮'));
    await check(base,b);await key.press('Escape');
    const j=await enter(-1,49);
    assert.ok(windows.size>=3);
    const menu=async()=>{
      await images.nth(1).click({button:'right'});
      await p.locator('#picture-menu').getByRole('button',{name:'移除此处引用'}).click();
    };
    await menu();
    const cut=b.replace(line(j),()=>line(j,'潮水','',false));
    await check(base,cut);await history();await check(base,b);await disk(base);
    await history(true);await check(base,cut);
    await save('liveSavePages',async()=>{
      await key.insertText('午');
    });
    await disk(cut);
    const late=cut.replace(line(j,'潮水','',false),()=>line(j,'潮水','',false).replace('  末行',' 午 末行'));
    await check(cut,late);await history();await check(cut,cut);
    await history(true);await check(cut,late);
    await save('liveSavePages');await check(late,late);await disk(late);
    await open();await ready();await check(late,late);await disk(late);
    console.log(JSON.stringify({bytes:100*2**20,finalBytes:100*2**20+Buffer.byteLength(late)-Buffer.byteLength(base),
      ...report(),comparisons:bands.comparisons}));
  },bands);
}
