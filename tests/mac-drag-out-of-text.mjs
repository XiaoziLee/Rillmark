import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macTextPoint} from './helpers/mac-text-point.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const doc='### Upstream **river**\n\nBefore moonlight\n\n> A clear morning\n\n- [x] Bright waters\n\nBelow green banks';
  const prepare=async(text,from,to)=>{
    await p.evaluate(text=>loadFile({name:'River.md',text}),text);
    const begin=await macTextPoint(p,from,3),last=await macTextPoint(p,to,3);
    const local=await macTextPoint(p,from,5);
    await p.evaluate(at=>draw(at),text.indexOf(from));
    assert.equal(await q('.inline-sheet').count(),0);
    await p.mouse.move(...begin);await p.mouse.down();
    return {last,local};
  };
  const preview=()=>p.evaluate(()=>!!globalThis.CSS?.highlights?.has('mac-prose-drag'));
  const paints=await p.evaluate(()=>!!globalThis.CSS?.highlights&&typeof Highlight==='function');
  for(const dense of [false,true])for(const [from,to,steps] of [
    ['Before','Upstream',1],['moonlight','waters',12],['banks','morning',10],['banks','Before',1]
  ]){
    const text=doc+(dense?'\n\nSpare text'.repeat(3600):'');
    const start=text.indexOf(from)+3,end=text.indexOf(to)+3;
    const [a,b]=[Math.min(start,end),Math.max(start,end)];
    const {last}=await prepare(text,from,to);
    await p.mouse.move(...last,{steps});
    if(paints)assert.ok(await preview());
    await p.mouse.up();assert.ok(!await preview());
    const selected=async()=>assert.deepEqual(await p.evaluate(()=>{
      const el=active?.field;
      return el&&[active.start+el.selectionStart,active.start+el.selectionEnd,el.selectionDirection,
        document.activeElement===el,!!active.node.querySelector('.mac-text-selection')];
    }),[a,b,end<start?'backward':'forward',true,true],JSON.stringify({from,to,steps,dense}));
    await selected();
    await k.insertText('顺流🌙');assert.ok(await p.evaluate(s=>serialized()===s,text.slice(0,a)+'顺流🌙'+text.slice(b)));
    await k.press('Meta+z');await selected();
    await k.press('Delete');assert.ok(await p.evaluate(s=>serialized()===s,text.slice(0,a)+text.slice(b)));
    await k.press('Meta+z');await selected();
    assert.ok(await p.evaluate(s=>serialized()===s&&!dirty,text));
  }
  // Re-enter the textarea before releasing. Let its native selection win.
  const {last,local}=await prepare(doc,'Before','waters');
  await p.mouse.move(...last,{steps:8});await p.mouse.move(...local,{steps:8});
  assert.ok(!await preview());
  await p.mouse.up();
  assert.deepEqual(await f.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),['Before moonlight',3,5]);
  await k.insertText('流');assert.equal(await p.evaluate(()=>serialized()),doc.replace('Before','Bef流e'));
  // A cancelled drag cannot give a subsequent click the previous anchor.
  await p.evaluate(()=>document.addEventListener('pointerdown',event=>window.mouseId=event.pointerId,{once:true}));
  const dest=await prepare(doc,'banks','morning');
  await p.mouse.move(...dest.last,{steps:7});
  await p.evaluate(()=>document.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerId:window.mouseId})));
  await p.mouse.up();assert.ok(!await preview());
  assert.equal(await q('.mac-range').count(),0);
  assert.equal(await p.evaluate(()=>serialized()),doc);
},{width:830,height:760});
console.log('A Mac native prose drag can leave the field in both directions, re-enter or cancel without retaining stale highlights');
