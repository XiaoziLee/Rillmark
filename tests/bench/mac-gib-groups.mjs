// RILLMARK_MAC_GIB_GROUPS_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {wheelTargets} from './mac-paragraph-scroll.mjs';
import {sampleRegions} from '../helpers/mac-sample-regions.mjs';

const bytes=2**30,region=2**21,page=65536,gap=(bytes-3*region)/2;
const zones=['上游','中游','下游'];
const heading=(i,n)=>'### '+zones[i]+n+'🌱';
function block(i,n,group='{}'){
  if(i===1)return '~~~js\r\nconst lake'+n+' = '+group+';\n~~~';
  const body=i?'A='+n+'+x_'+group:'F='+n+'+\\frac'+group+'{2}';
  return '$$\r\n'+body+'\r\n$$';
}
const parts=zones.map((_,i)=>Array.from({length:512},(_,n)=>{
  const s=(i+n===0?'\ufeff':'')+heading(i,n)+'\r\n\r\n'+block(i,n)+'\r\n\r\n';
  return s+'p'.repeat(4096-Buffer.byteLength(s)-4)+'\r\n\r\n';
}).join(''));
function change(input,i,n,group){
  const from=block(i,n);
  assert.equal(input[i].split(from).length,2);
  // Replacement strings treat a literal pair of dollars as one.
  return input.map((s,j)=>j===i?s.replace(from,()=>block(i,n,group)):s);
}

export async function macGiBGroups(exercise){
  const bands=sampleRegions(parts,[gap,gap]);
  await exercise(parts,async({p,key,save,history,open,disk,check})=>{
    const {pick,report,windows}=wheelTargets(p);
    const ready=()=>p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&
      !paper.hasAttribute('data-context-pending')&&paper.querySelector('.flow-run h3'));
    const caret=async(i,n,group)=>{
      const [left,right]=block(i,n,group).replaceAll('\r\n','\n').split('|');
      const got=await p.evaluate(()=>{
        const f=active.field;
        return [f===document.activeElement,f.value,f.selectionStart,f.selectionEnd];
      });
      assert.deepEqual(got,[true,left+right,left.length,left.length]);
    };
    await disk(parts);
    let current=parts,late;
    for(const [i,offset,limit] of [[0,0,68],[1,bytes/2,332],[2,bytes-8*page,304]]){
      if(i){
        await key.press('Escape');
        await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),offset/page);
      }
      await ready();
      const n=i===1?await pick(1,limit,'.code pre code','const lake','.syntax-keyword',660):
        await pick(i?-1:1,limit,'h3',zones[i],null,660);
      if(i!==1){
        await key.press('Meta+ArrowLeft');await key.press('ArrowDown');
      }
      await key.press('Meta+ArrowRight');
      for(let j=0;j<[4,2,1][i];j++)await key.press('ArrowLeft');
      await caret(i,n,'{|}');
      const before=current,modified=group=>change(before,i,n,group);
      await key.press('Backspace');await check(parts,modified(''));await caret(i,n,'|');
      await history();await check(parts,before);await caret(i,n,'{|}');
      await history(true);await check(parts,modified(''));
      await history();await check(parts,before);await caret(i,n,'{|}');
      if(i===2){
        await key.insertText('i,j');await caret(i,n,'{i,j|}');
        await key.type('}');await caret(i,n,'{i,j}|');
        current=modified('{i,j}');await check(parts,current);
        late=modified('{i,j}()');
        break;
      }
      const indent=i?'  ':'',expanded=middle=>'{\r\n'+indent+middle+'\r\n}';
      await key.press('Enter');await check(parts,modified(expanded('')));await caret(i,n,expanded('|'));
      await history();await check(parts,before);await caret(i,n,'{|}');
      await history(true);await check(parts,modified(expanded('')));await caret(i,n,expanded('|'));
      const value=i?'speed: 2':'i+1';
      await key.insertText(value);
      current=modified(expanded(value));await check(parts,current);await caret(i,n,expanded(value+'|'));
      assert.ok(await p.locator(i?'.mac-code-layer':'.equation-preview mfrac').isVisible());
      await key.press('Backspace');await check(parts,modified(expanded(value.slice(0,-1))));
      await history();await check(parts,current);
    }
    await disk(parts);
    await save('liveSavePages',async()=>{
      await key.type('(');await check(parts,late);
    });
    await disk(current);await check(current,late);
    await history();await check(current,current);await history(true);await check(current,late);
    await save('liveSavePages');await disk(late);await check(late,late);
    await history();await check(late,current);await history(true);await check(late,late);
    await open();await ready();await check(late,late);await disk(late);
    assert.ok(windows.size>=6,JSON.stringify(report()));
    console.log(JSON.stringify({...report(),bytes,comparisons:bands.comparisons}));
  },bands);
}
