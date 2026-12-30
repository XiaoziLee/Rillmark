import {test} from './browser.mjs';
import {diskDrag} from './helpers/mac-disk-drag.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const prepare=await diskDrag(p,k,q);
  const step=()=>k.press('Shift+ArrowLeft');
  for(const dense of [false,true])for(const prefix of ['# ','### ','> ','> > ','- [x] ','12. ']){
    const text=prefix+'Dawn\n\nWater'+(dense?'\n\nLight'.repeat(3700):'');
    const start=prefix.length;
    await p.evaluate(({text,start})=>{loadFile({name:'Dawn.md',text});draw(start)},{text,start});
    const check=async end=>assert.deepEqual(await f.evaluate(el=>[!!state.dense,el.selectionStart,
      el.selectionEnd,el.value.slice(el.selectionStart,el.selectionEnd),dirty]),[dense,start,end,text.slice(start,end),false]);
    await step();await check(start);
    await k.press('ArrowRight');await step();await check(start+1);
    await step();await check(start+1);
    await k.insertText('江');
    assert.ok(await p.evaluate(s=>serialized()===s,text.replace('Dawn','江awn')));
    await k.press('Meta+z');await check(start+1);
  }
  // The hidden stream selection must not cross the same boundary either.
  const {begin,last,check,text}=await prepare(['morning',3],['Upstream',1],'morning');
  await p.mouse.move(...begin);await p.mouse.down();
  await p.mouse.move(...last,{steps:8});await p.mouse.up();
  await step();await step();await check(text.indexOf('Upstream'));
},{width:830,height:760});
console.log('Shift Left stops before the hidden first heading, quote, task or list prefix in ordinary, virtual and paged files');
