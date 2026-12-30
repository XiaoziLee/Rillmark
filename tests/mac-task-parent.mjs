import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,a,b=a)=>p.evaluate(({text,a,b})=>{
    loadFile({name:'Tasks.md',text});draw(a,b);
    active.field.setSelectionRange(a,b,'backward');
  },{text,a,b});
  const check=async(text,a,b,changed)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),active.start+el.selectionStart,active.start+el.selectionEnd,el.selectionDirection,dirty
  ]),[text,a,b,'backward',changed]);
  for(const prefix of ['','> ','> > ']){
    const input=['- [ ] Parent🌱','  - [x] First','  - [ ] Next','','  说明','- [ ] Last']
      .map(row=>row?prefix+row:prefix.trimEnd()).join('\n');
    const from=input.indexOf('说明'),to=from+2;
    await open(input,from,to);
    await k.press('Control+x');const parent=input.replace('[ ] Parent','[x] Parent');
    await check(parent,from,to,true);
    assert.deepEqual(await q('.mac-live-task').evaluateAll(boxes=>boxes.map(n=>n.checked)),[true,true,false,false]);
    await k.press('Meta+z');await check(input,from,to,false);
    await k.press('Meta+Shift+z');await check(parent,from,to,true);
    await open(input,from,input.length);
    await p.evaluate(()=>rillNative({type:'menu',command:'toggleTasks'}));
    await check(parent.replace('[ ] Last','[x] Last'),from,input.length,true);
    await k.press('Meta+z');await check(input,from,input.length,false);
  }
});
console.log('Mac parent note shortcuts exclude intervening children and preserve quoted reverse ranges');
