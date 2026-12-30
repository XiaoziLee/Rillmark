import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macTextPoint} from './helpers/mac-text-point.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const doc='### Upstream **river**\n\nBefore moonlight\n\n> 轻舟 🌊 clear morning\n\n- [x] Bright waters\n\nBelow green banks';
  for(const dense of [false,true])for(const [from,to] of [
    ['Upstream','waters'],['waters','Upstream'],['banks','morning'],
    ['Before','banks'],['waters','Before'],['Upstream','Before']
  ]){
    const text=doc+(dense?'\n\nOther words'.repeat(3300):'');
    const start=text.indexOf(from)+3,end=text.indexOf(to)+3;
    const [a,b]=[Math.min(start,end),Math.max(start,end)];
    const direction=end<start?'backward':'forward';
    await p.evaluate(text=>loadFile({name:'River.md',text}),text);
    const finish=await macTextPoint(p,to,3);
    // The pointer starts outside the editor. Its old caret is deliberately
    // elsewhere, even when a plain textarea is the destination.
    await p.evaluate(at=>draw(at),end-3);
    const begin=await macTextPoint(p,from,3);
    await p.mouse.move(...begin);await p.mouse.down();
    await p.mouse.move(...finish,{steps:10});await p.mouse.up();
    const selected=async()=>assert.deepEqual(await p.evaluate(()=>{
      const f=active?.field;
      return f&&[active.start+f.selectionStart,active.start+f.selectionEnd,f.selectionDirection,
        document.activeElement===f,!!active.node.querySelector('.mac-text-selection'),!dirty];
    }),[a,b,direction,true,true,true],JSON.stringify({from,to,dense}));
    await selected();
    for(const apply of ['replace','delete']){
      if(apply==='replace')await k.insertText('水面');
      else await k.press('Backspace');
      assert.ok(await p.evaluate(s=>serialized()===s&&dirty,
        text.slice(0,a)+(apply==='replace'?'水面':'')+text.slice(b)));
      await k.press('Meta+z');await selected();
      assert.ok(await p.evaluate(s=>serialized()===s,text));
    }
  }
},{width:830,height:760});
console.log('Dragging into a Mac paragraph uses the actual release glyph, preserving both directions and undo');
