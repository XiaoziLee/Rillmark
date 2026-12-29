import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    Object.defineProperty(navigator,'platform',{value:'MacIntel'});
    window.commands=[];
    window.ipc={postMessage:s=>{
      const msg=JSON.parse(s);
      if(msg.op==='movePicture')commands.push(msg);
      if(msg.op==='image'){
        const url=document.createElement('canvas').toDataURL();
        queueMicrotask(()=>rillNative({type:'image',path:msg.path,base:msg.base,url}));
      }
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const source='一 ![甲](图.png) 二\n\n`![样例](图.png)` 三 <img src="./图.png" alt="乙">';
  const trimmed='一  二\n\n`![样例](图.png)` 三 ';
  const text=()=>p.evaluate(()=>state.text);
  const load=()=>p.evaluate(text=>rillNative({type:'opened',name:'甲.md',text,size:text.length,documentId:2}),source);
  const open=async()=>{
    await q('#paper img').first().click({button:'right'});
    await q('#picture-menu').getByText('将原图移入废纸篓…').click();
  };
  const submit=q('#picture-recycle [type=submit]');
  const last=()=>p.evaluate(()=>commands.at(-1));
  const reply=info=>p.evaluate(i=>rillNative({type:'pictureMoved',id:commands.at(-1).id,...i}),info);
  await load();await open();
  assert.match(await q('#picture-recycle small').textContent(),/2 处直接引用/);
  assert.equal(await p.evaluate(()=>document.activeElement.textContent),'取消');
  await k.press('Enter');assert.equal(await last(),undefined);
  await open();await submit.click();
  assert.equal((await last()).action,'trash');
  await reply({cancelled:true});assert.equal(await text(),source);
  await open();await submit.click();await reply({message:'无法移走'});
  assert.equal(await text(),source);
  await open();await submit.click();await reply({trashed:true,token:31});
  assert.equal(await text(),trimmed);
  await k.press('Control+z');assert.equal((await last()).action,'restore');
  assert.equal((await last()).token,31);assert.equal(await text(),trimmed);
  await reply({token:31});assert.equal(await text(),source);
  await k.press('Control+Shift+z');assert.equal((await last()).action,'retrash');
  await reply({token:31,trashed:true});assert.equal(await text(),trimmed);
  await k.press('Control+z');await reply({token:31});
  await k.press('Control+Shift+z');await reply({message:'恢复后原图已被更改'});
  assert.equal(await text(),source);
  await q('#picture-recovery').getByText('仅重做正文').click();
  assert.equal(await text(),trimmed);
  const failed=await p.evaluate(()=>commands.length);
  await k.press('Control+z');assert.equal(await text(),source);
  assert.equal(await p.evaluate(()=>commands.length),failed);
  await load();await open();await submit.click();await reply({token:null,trashed:true});
  const count=await p.evaluate(()=>commands.length);
  await k.press('Control+z');assert.equal(await text(),source);
  assert.equal(await p.evaluate(()=>commands.length),count);
  assert.match(await q('#toast').textContent(),/仅更新文字/);
});
