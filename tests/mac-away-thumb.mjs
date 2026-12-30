import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macAway} from './helpers/mac-away.mjs';
import {macTableWindow} from './helpers/mac-cell-file.mjs';

for(const n of [1260,17500,27440])await test(async(p,k,f,q)=>{
  const {cell,settle,away}=await macTableWindow(p,k,q,n);
  const read=()=>p.evaluate(()=>{
    const view=scrollPane.getBoundingClientRect(),t=original;
    const row=[...paper.querySelectorAll('.flow-run:not(.parked-field) tbody tr')]
      .find(tr=>tr.getBoundingClientRect().top>=view.top);
    return {
      top:scrollPane.scrollTop,span:scrollPane.scrollHeight-scrollPane.clientHeight,
      active:!!active&&active.fragmentCell?.input===t&&document.activeElement===t,
      selection:[t.selectionStart,t.selectionEnd,t.selectionDirection],
      first:row?.cells[0].textContent,dy:t.getBoundingClientRect().top-view.top,
      pristine:!dirty&&!pageEdits.size
    };
  });
  for(const [ratio,delta] of [[false,0],[true,0],[false,39],[true,57]]){
    const before=await read();
    assert.ok(before.active&&before.top>0&&before.dy>120);
    await away();await settle();
    const other=await read();
    assert.ok(!other.active&&other.first!==before.first);
    // An absolute scroll offset and a fraction of the scroll track are
    // different requests because the final window has a short last page.
    const target=Math.round(before.top*(ratio?other.span/before.span:1))+delta;
    await p.evaluate(top=>scrollPane.scrollTop=top,target);
    await settle();
    const after=await read(),why=JSON.stringify({n,ratio,delta,before,after});
    assert.ok(after.active&&after.pristine&&Math.abs(after.dy-before.dy+delta)<=2,why);
    assert.deepEqual(after.selection,[0,2,'backward']);
    if(!delta)assert.equal(after.first,before.first,why);
  }
  const old=await p.evaluate(()=>state.text);
  await k.insertText('雾🌙');
  assert.equal(await cell.inputValue(),'雾🌙'+String(n).slice(1));
  await k.press('Meta+z');await settle();
  assert.ok(await p.evaluate(s=>state.text===s&&!dirty&&!pageEdits.size,old));
},{width:830,height:760});
await test(async(p,k,f,q)=>{
  const {point,place,away,changed,undo}=await macAway(p,k,q);
  await place(point('Blue'),point('Blue',4),true);
  const frame=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  await frame();
  const before=await p.evaluate(()=>[scrollPane.scrollTop,active.node.getBoundingClientRect().top]);
  await away(false);
  await p.evaluate(()=>{
    const send=window.ipc.postMessage;
    window.ipc.postMessage=raw=>{
      if(JSON.parse(raw).op!=='readWindow')return send(raw);
      window.release=()=>{window.ipc.postMessage=send;return send(raw)};
    };
    scrollPane.scrollTop=scrollPane.scrollHeight*.17;
  });
  await p.waitForFunction(()=>!!window.release&&flow.reading);
  await p.evaluate(y=>scrollPane.scrollTop=y,before[0]);
  await frame();
  // The original text and its source pages are already retained. A
  // superseded read need not return before this edit becomes visible.
  assert.ok(await p.evaluate(()=>active?.field===owner&&owner===document.activeElement&&!flow.reading));
  await p.evaluate(()=>window.release());await frame();
  const after=await p.evaluate(()=>[active.node.getBoundingClientRect().top,flow.cursor(),
    flow.cursor(true),active.field.selectionDirection]);
  assert.ok(Math.abs(after[0]-before[1])<=2);
  assert.deepEqual(after.slice(1),[point('Blue'),point('Blue',4),'backward']);
  await k.insertText('溪');await changed('Blue','溪');await undo();
});
console.log('Absolute and proportional seeks recover the selected Mac row or paragraph before a late read can steal focus');
