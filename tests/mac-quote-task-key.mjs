import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const start='> ### 晨间\n>\n> > - [ ] 同名🌙\n> >   备注\n> > - [x] 同名🌙\n> >   ';
  const input=start+'备注\n> > - [ ] 末尾\n> >\n> > 收笔';
  const open=end=>p.evaluate(({text,a,b})=>{
    loadFile({name:'采样.md',text});draw(a,b);
    active.field.setSelectionRange(a,b,'backward');
  },{text:input,a:start.length,b:end});
  const verify=async(text,end,changed=true)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),active.start+el.selectionStart,active.start+el.selectionEnd,el.selectionDirection,dirty
  ]),[text,start.length,end,'backward',changed]);
  const end=start.length+2;
  await open(end);await k.press('Control+x');await verify(input.replace('[x]','[ ]'),end);
  await k.press('Meta+z');await verify(input,end,false);
  await k.press('Meta+Shift+z');await verify(input.replace('[x]','[ ]'),end);
  await p.evaluate(()=>rillNative({type:'menu',command:'toggleTasks'}));await verify(input,end,false);
  const last=input.indexOf('末尾')+2;
  await open(last);await k.press('Control+x');
  await verify(input.replace('[x]','[ ]').replace('[ ] 末尾','[x] 末尾'),last);
  await k.press('Meta+z');await verify(input,last,false);
  await open(input.length);await k.press('Control+x');await verify(input,input.length,false);
  await open(end);await f.dispatchEvent('compositionstart');await k.press('Control+x');
  await f.dispatchEvent('compositionend');await verify(input,end,false);
});
console.log('Mac task shortcuts keep reversed ranges and find the correct owner in repeated, nested quote continuations');
