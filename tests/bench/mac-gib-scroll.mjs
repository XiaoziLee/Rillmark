// Opt in with RILLMARK_MAC_GIB_ONLY=1. Uses a dedicated native temporary
// file, never an existing document. Allow several GiB of free scratch space.
import assert from 'node:assert/strict';
import {wheelTargets} from './mac-paragraph-scroll.mjs';
import {sampleRegions} from '../helpers/mac-sample-regions.mjs';
import {startPreedit} from '../helpers/preedit.mjs';

const MiB=2**20,bytes=1024*MiB,region=2*MiB,page=65536;
const gap=(bytes-3*region)/2,gaps=[gap,gap];
const heading=(i,n)=>'### '+['河源','中游','入海口'][i]+n+'🌱';
const child=n=>'  - [x] 水纹'+n+'🌙';
const formula=n=>'h_{'+n+'}=\\sum_{i=10}^{n-1} x_i';
const parts=[0,1,2].map(i=>Array.from({length:512},(_,n)=>{
  const start=(i===0&&n===0?'\ufeff':'')+heading(i,n)+'\r\n\r\n'+
    '- [ ] 流速'+n+'\r\n'+child(n)+'\r\n\r\n$$\r\n'+formula(n)+'\r\n$$\r\n\r\n';
  return start+'i'.repeat(4096-Buffer.byteLength(start)-4)+'\r\n\r\n';
}).join(''));
const length=parts=>parts.reduce((n,s)=>n+Buffer.byteLength(s),2*gap);
assert.equal(length(parts),bytes);
const replace=(source,index,before,after)=>{
  const text=source[index];
  assert.ok(text.includes(before)&&text.indexOf(before)===text.lastIndexOf(before));
  return source.map((s,i)=>i===index?s.replace(before,after):s);
};

export async function macGiBScroll(exercise){
  const bands=sampleRegions(parts,gaps);
  await exercise(parts,async({p,key,save,history,open,disk,check})=>{
    const {pick,report,windows}=wheelTargets(p);
    const start=performance.now(),timings={};
    const mark=key=>{
      timings[key]=Math.round(performance.now()-start);
      console.log(key,timings[key]+' ms');
    };
    const ready=()=>p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&paper.querySelector('.flow-run h3'));
    const seek=async offset=>{
      await key.press('Escape');
      await p.evaluate(async at=>{
        const point={page:at,offset:0};
        await flow.jump(point,point,false);
      },offset/page);
      await ready();
    };
    await ready();mark('ready');await disk(parts);mark('initialCheck');
    const h=await pick(1,76,'h3','河源');
    await key.press('Meta+ArrowRight');await key.insertText('上岸');
    const a=replace(parts,0,heading(0,h),heading(0,h)+'上岸');
    await check(parts,a);await history();await check(parts,parts);
    await history(true);await check(parts,a);
    // Cross from a heading into a nested task list after scrolling. Both
    // visual fields must survive undo, including the checked child.
    const selected=async direction=>{
      await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending')||active?.contextChecked);
      assert.deepEqual(await p.evaluate(()=>{
        const f=active.field,view=active.node.querySelector('.inline-sheet');
        return [f.value.slice(f.selectionStart,f.selectionEnd),f.selectionDirection,
          !!view?.querySelector('h3'),Array.from(view?.querySelectorAll('li input')??[],e=>e.checked)];
      }),['\n\n- [ ] ',direction,true,[false,true]]);
    };
    const ime=await startPreedit(p);
    const preedit=async(direction,expected,word,spelling)=>{
      for(const cancel of [true,false]){
        for(const value of [spelling[0],spelling]){
          await ime.compose(value);
          assert.deepEqual(await p.evaluate(()=>{
            const view=active.node.querySelector('.inline-sheet');
            return [composing,document.activeElement===active.field,
              view?.querySelector('h3 .mac-marked-text')?.textContent,
              Array.from(view?.querySelectorAll('li input')??[],el=>el.checked)];
          }),[true,true,value,[true]]);
        }
        await check(parts,expected);
        if(cancel){
          await ime.compose('');
          await selected(direction);await check(parts,expected);
        }else await ime.commit(word);
      }
    };
    const gap='\r\n\r\n- [ ] ',lead=heading(0,h)+'上岸';
    const joined=replace(a,0,lead+gap,lead);
    await key.press('Shift+ArrowRight');await selected('forward');
    await preedit('forward',a,'停泊','tingbo');
    await check(parts,replace(a,0,lead+gap,lead+'停泊'));
    await history();await check(parts,a);await selected('forward');
    await key.press('Delete');await check(parts,joined);
    await history();await check(parts,a);await selected('forward');
    await history(true);await check(parts,joined);
    await history();await check(parts,a);await selected('forward');

    mark('head');await seek(bytes/2);mark('middleView');
    const m=await pick(1,348,'ul ul li','水纹');
    await key.press('Meta+ArrowRight');await key.press('Enter');await key.press('Enter');
    await key.insertText('补记🌙');await key.press('Control+x');
    const b=replace(a,1,'- [ ] 流速'+m+'\r\n'+child(m),'- [x] 流速'+m+'\r\n'+child(m)+'\r\n\r\n  补记🌙');
    await check(parts,b);await history();await check(parts,replace(b,1,'- [x] 流速'+m,'- [ ] 流速'+m));
    await history(true);await check(parts,b);

    mark('middle');await seek(bytes-4*page);mark('endView');
    const j=await pick(-1,385,'h3','入海口');
    await key.press('Meta+ArrowRight');await key.press('Backspace');
    const c=replace(b,2,heading(2,j),heading(2,j).slice(0,-2));
    await check(parts,c);mark('end');await disk(parts);
    const last=heading(2,j).slice(0,-2);
    const d=replace(c,2,last+gap,last+'终点');
    await save('liveSavePages',async()=>{
      await key.press('ArrowRight');await key.press('Shift+ArrowLeft');await selected('backward');
      await preedit('backward',c,'终点','zhongdian');await check(parts,d);
    });
    mark('firstSave');await disk(c);await check(c,d);await history();await check(c,c);
    await selected('backward');
    await history();await check(c,b);await disk(c);
    await history(true);await check(c,c);await history(true);await check(c,d);
    await save('liveSavePages');mark('secondSave');await disk(d);await check(d,d);
    await open();await ready();await check(d,d);await disk(d);
    assert.ok(windows.size>=6);
    assert.equal(await p.locator('.flow-run math .rm-series').first().count(),1);
    mark('reopened');console.log(JSON.stringify({...report(),bytes,finalBytes:length(d),comparisons:bands.comparisons,timings}));
  },bands);
}
