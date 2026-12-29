import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.recentActions=[];
    window.ipc={postMessage:raw=>{
      const req=JSON.parse(raw);
      if(req.op==='recents')recentActions.push(req);
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const last=()=>p.evaluate(()=>recentActions.at(-1));
  const reply=data=>p.evaluate(data=>rillNative({
    type:'recents',paused:false,rows:[{key:'a',name:'笔记.md',folder:false}],...data
  }),data);
  const mac=q('#recent-macos');
  await f.fill('未保存的内容');
  await q('#recent-open').click();await reply({});
  assert.equal(await mac.count(),0);
  await k.press('Escape');
  await q('#recent-open').click();await reply({macRecent:false});
  assert.ok(await mac.isEnabled()&&!await mac.isChecked());
  await mac.check();
  assert.deepEqual(await last(),{op:'recents',action:'macRecentOn'});
  assert.ok(await mac.isDisabled());
  await reply({macRecent:true});assert.ok(await mac.isChecked());
  await q('#recent-pause').click();await reply({macRecent:true,paused:true});
  assert.ok(await mac.isEnabled());
  await mac.uncheck();
  assert.deepEqual(await last(),{op:'recents',action:'macRecentOff'});
  await reply({macRecent:false,paused:true});
  assert.ok(await mac.isDisabled());
  await q('#recent-all').click();
  assert.match(await q('#recent-documents output').innerText(),/macOS 最近项目不受影响/);
  await q('#recent-all').click();
  assert.deepEqual(await last(),{op:'recents',action:'clearAll'});
  await reply({failed:true});
  assert.equal(await mac.count(),0);
  await k.press('Escape');
  assert.equal(await f.inputValue(),'未保存的内容');
  assert.ok(await p.evaluate(()=>dirty));
},{width:430,height:610});
console.log('macOS system recents are separately opt-in, can be disabled while paused and stay private on unsupported hosts');
