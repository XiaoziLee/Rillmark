import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mathSeek} from './helpers/mac-math-seek.mjs';

for(const keyboard of [false,true])await test(async(p,k,f,q)=>{
  const tex='\\frac{1}{2}',formula='$$\n'+tex+'\n$$';
  const tail='### Tide\n\n'+formula+'\n\nNotes.';
  await mathSeek(p,q,tail,tail.length-1);
  const tool=q('#paper .mac-tex-open'),math=q('#paper math[display=block]');
  await math.scrollIntoViewIfNeeded();
  await p.evaluate(()=>document.fonts.ready);
  if(keyboard)await tool.focus();
  else{
    await math.hover();
    await tool.hover();
    await p.mouse.down();
  }
  await tool.evaluate(el=>{
    window.toolBefore=el;
    window.removed=false;
    const watch=new MutationObserver(rows=>{
      if(rows.some(r=>[...r.removedNodes].some(n=>n.contains(el))))window.removed=true;
    });
    watch.observe(paper,{childList:true,subtree:true});
  });
  await p.evaluate(()=>releaseMath());
  await p.waitForFunction(()=>paper.querySelector('math[display=block]')?.textContent.endsWith('(3)'));
  assert.deepEqual(await tool.evaluate(el=>[el===toolBefore,removed,el===document.activeElement,
    getComputedStyle(el).opacity,dirty]),[true,false,keyboard,'1',false]);
  if(keyboard)await k.press('Enter');
  else await p.mouse.up();
  await p.waitForFunction(()=>!!active?.node?.querySelector('.mac-equation'));
  assert.deepEqual(await f.evaluate(el=>[el.value,el.selectionStart,el===document.activeElement]),
    [formula,3+tex.length,true]);
  await k.insertText('+1');
  assert.ok(await p.evaluate(()=>dirty&&pageEdits.size===1));
  await k.press('Meta+z');
  await p.waitForFunction(()=>!pageBusy&&!flow.reading&&!dirty);
  assert.ok(await p.evaluate(tail=>state.text.endsWith(tail),tail));
},{width:780,height:620});
console.log('The Mac equation button holds mouse and keyboard focus across an asynchronous number, edit and undo');
