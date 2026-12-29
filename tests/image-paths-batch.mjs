import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(10000);
  await p.addInitScript(()=>{
    window.queries=[];
    window.ipc={postMessage:s=>{
      const m=JSON.parse(s);if(m.op!=='image')return;
      if(m.locationId){queries.push(m);return}
      queueMicrotask(()=>rillNative({type:'image',base:m.base,path:m.path,url:null}));
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const relative='./图/图%20一.png',absolute='/Users/作者 甲/图/图%20一.png';
  const html='<img src="'+relative+'" width="33%" alt="月亮">';
  const input='🌙 ![图]('+relative+' "原题")\n\n'+html+'\n\n![乙](./bad.gif)\n\n'+
    '![外](https://example.invalid/img.jpg)\n\n`![例]('+relative+')`\n\n![丙](../doc.png)';
  const output=input.replace('('+relative,'(<'+absolute+'>').replace(html,html.replace(relative,absolute));
  const load=(text,documentId=1)=>p.evaluate(arg=>rillNative({type:'opened',name:'本稿.md',...arg}),{text,documentId});
  const dialog=q('#picture-paths'),run=dialog.locator('button').last(),cancel=dialog.locator('button').first();
  const value=()=>p.evaluate(()=>[serialized(),dirty]);
  const start=async mode=>{
    await q('#view').click();await q('#convert-picture-paths').click();
    await dialog.waitFor();await dialog.locator('select').selectOption(mode);
    if(mode==='absolute')assert.match(await dialog.textContent(),/用户名/);
    await run.click();
    return p.evaluate(()=>queries.at(-1));
  };
  const reply=(id,more={relative,absolute})=>p.evaluate(({id,more})=>rillNative({type:'pictureLocation',id,...more}),{id,more});
  const convertible=()=>p.waitForFunction(()=>document.querySelector('#picture-paths button:last-child')?.textContent==='应用转换');
  await load(input);
  const first=await start('absolute');
  assert.equal(first.path,relative);
  await cancel.click();await reply(first.locationId);
  assert.deepEqual(await value(),[input,false]);
  const second=await start('absolute');
  await reply(first.locationId);
  assert.ok(await run.isDisabled());await reply(second.locationId);
  const missing=await p.evaluate(()=>queries.at(-1));
  assert.equal(missing.path,'./bad.gif');
  await reply(missing.locationId,{message:'图片丢失'});await convertible();
  assert.equal(await p.evaluate(()=>queries.length),3);
  assert.match(await dialog.textContent(),/图片丢失/);
  assert.match(await dialog.locator('output').textContent(),/修改 2 处引用，保留 3 处/);
  assert.deepEqual(await value(),[input,false]);
  await run.click();assert.deepEqual(await value(),[output,true]);
  await k.press('Control+z');assert.deepEqual(await value(),[input,false]);
  await k.press('Control+y');assert.deepEqual(await value(),[output,true]);
  await k.press('Escape');
  const back=await start('relative');
  assert.equal(back.path,absolute);await reply(back.locationId);await convertible();
  await run.click();assert.deepEqual(await value(),[input,false]);
  const late=await start('absolute');await load('隔离文稿',2);
  await reply(late.locationId);
  assert.equal(await dialog.count(),0);assert.deepEqual(await value(),['隔离文稿',false]);
  const win='![Win](C:/doc/ab.png)';
  await load(win,3);
  const path=await start('relative');assert.equal(path.path,'C:/doc/ab.png');
  await reply(path.locationId,{relative:'./ab.png',absolute:path.path});await convertible();
  await p.evaluate(()=>{pendingSave={}});
  await run.click();assert.deepEqual(await value(),[win,false]);
});
console.log('Document-wide local picture conversion previews, deduplicates and applies one undoable change');
