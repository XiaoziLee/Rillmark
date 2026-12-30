import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.emulateMedia({reducedMotion:'no-preference'});
  await p.reload();await q('body[data-ready]').waitFor();
  // Freeze the mark at both halves of its cycle, independent of test speed.
  await p.addStyleTag({content:'body.mac-writing #paper .inline-caret::after{animation-play-state:paused!important;animation-delay:var(--time,0s)!important}'});
  const read=delay=>p.evaluate(delay=>{
    const el=paper.querySelector('.inline-sheet .inline-caret');
    el.style.setProperty('--time',delay+'s');
    const style=getComputedStyle(el,'::after'),box=el.getBoundingClientRect();
    const field=active.field;
    return {blink:style.animationName,period:style.animationDuration,opacity:style.opacity,
      ink:style.borderRightColor,thickness:parseFloat(style.borderRightWidth),
      place:[box.x,box.y,box.height,field.selectionEnd,scrollPane.scrollTop],focused:document.activeElement===field};
  },delay);
  for(const text of ['### Water','> Depth **5** m','- [x] First\n- Second','An **emphasis** here']){
    await p.evaluate(text=>{loadFile({name:'Notes.md',text});draw(text.length)},text);
    const on=await read(-.1),off=await read(-.7);
    assert.equal(on.blink,'mac-caret-blink');
    assert.equal(parseFloat(on.period),1.1);
    assert.ok(on.focused&&on.thickness>0&&on.place[3]===text.length);
    assert.notEqual(on.ink,off.ink);
    assert.match(off.ink,/^rgba\(0, 0, 0, 0\)$|^transparent$/);
    assert.deepEqual(off,{...on,ink:off.ink});
    assert.equal(off.opacity,'1');
    await p.emulateMedia({reducedMotion:'reduce'});
    const still=await read(-.7);
    assert.deepEqual([still.blink,still.ink,still.place],['none',on.ink,on.place]);
    await p.emulateMedia({reducedMotion:'no-preference'});
    await k.insertText('🌿');assert.equal(await f.inputValue(),text+'🌿');
    await k.press('Meta+z');assert.equal(await f.inputValue(),text);
  }
});
console.log('Mac caret ink blinks in place, stays visible with reduced motion and keeps selection through undo');
