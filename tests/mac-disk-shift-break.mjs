import {test} from './browser.mjs';
import {diskDrag} from './helpers/mac-disk-drag.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const prepare=await diskDrag(p,k,q);
  for(const [from,to,offset,move] of [
    ['Upstream','Bright',1,'Left'],['banks','morning',6,'Right'],
    ['Upstream','轻舟',1,'Left'],['banks','moonlight',8,'Right']
  ]){
    const {begin,last,check,text}=await prepare([from,3],[to,offset],from);
    await p.mouse.move(...begin);await p.mouse.down();
    await p.mouse.move(...last,{steps:8});await p.mouse.up();
    const left=move==='Left',step=()=>k.press('Shift+Arrow'+move);
    const back=()=>k.press('Shift+Arrow'+(left?'Right':'Left'));
    const edge=text.indexOf(to)+(left?0:to.length);
    const next=to==='Bright'?text.indexOf('morning')+7:to==='morning'?text.indexOf('Bright'):
      to==='轻舟'?text.indexOf('moonlight')+9:text.indexOf('轻舟');
    const focus=()=>p.evaluate(()=>streamSelection.current?.focus?.offset);
    assert.equal(await focus(),text.indexOf(to)+offset);
    await step();assert.equal(await focus(),edge);
    await step();assert.equal(await focus(),next);
    await back();assert.equal(await focus(),edge);
    await step();await check(next);
  }
},{width:830,height:760});
console.log('A disk drag followed by Shift crosses a hidden task or quote prefix as one break and restores it on undo');
