import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.queries=[];
    window.ipc={postMessage:s=>{
      const m=JSON.parse(s);if(m.op!=='image')return;
      if(m.locationId){queries.push(m);return}
      const url=document.createElement('canvas').toDataURL();
      queueMicrotask(()=>rillNative({type:'image',base:m.base,path:m.path,url}));
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const relative='./素材/图%20一.png',absolute='/Users/样本 作者/素材/图%20一.png';
  const original='前 ![甲]('+relative+' "说明") 后\n\n![乙]('+relative+')';
  const changed=original.replace('('+relative,'(<'+absolute+'>');
  const load=(text,doc=1)=>p.evaluate(({text,doc})=>rillNative({type:'opened',name:'本稿.md',documentId:doc,text}),{text,doc});
  const box=q('#picture-path-change'),accept=box.getByText('转换此处引用');
  const current=()=>p.evaluate(()=>[serialized(),dirty]);
  const open=async(fromAbs=false)=>{
    await q('#paper img, #paper .image-missing').first().click({button:'right'});
    await q('#picture-menu').getByText(fromAbs?'改用相对路径…':'改用绝对路径…').click();
    assert.ok(await accept.isDisabled());
    return p.evaluate(()=>queries.at(-1));
  };
  const reply=(id,more={relative,absolute})=>p.evaluate(({id,more})=>rillNative({type:'pictureLocation',id,...more}),{id,more});
  await load(original);const first=await open();
  assert.equal(first.path,relative);assert.equal(first.documentId,1);
  await reply(first.locationId);
  assert.equal(await box.locator('output').textContent(),absolute);
  assert.equal(await p.evaluate(()=>document.activeElement.textContent),'取消');
  await k.press('Enter');
  assert.deepEqual(await current(),[original,false]);
  const second=await open();
  await reply(first.locationId);assert.ok(await accept.isDisabled());
  await reply(second.locationId);await accept.click();
  assert.deepEqual(await current(),[changed,true]);
  await p.waitForFunction(()=>paper.querySelector('img[alt=甲]')?.naturalWidth);
  await k.press('Control+z');assert.deepEqual(await current(),[original,false]);
  await k.press('Control+y');assert.deepEqual(await current(),[changed,true]);
  await k.press('Escape');
  const third=await open(true);await reply(third.locationId);await accept.click();
  assert.deepEqual(await current(),[original,false]);
  const bad=await open();await reply(bad.locationId,{message:'移动或删除'});
  assert.ok(await accept.isDisabled());assert.match(await box.locator('output').textContent(),/移动/);
  await k.press('Escape');const late=await open();
  const img='<img src="'+absolute+'" alt="图" width="45%">';
  await load(img,2);await reply(late.locationId);
  assert.equal(await box.count(),0);assert.deepEqual(await current(),[img,false]);
  assert.equal(await q('#paper .image-missing').count(),1,await q('#paper').innerHTML());
  const html=await open(true);await reply(html.locationId);await accept.click();
  assert.deepEqual(await current(),[img.replace(absolute,relative),true]);
  assert.equal(await q('#paper img').getAttribute('width'),'45%');
  await load('![网址](https://example.invalid/image.jpg)',3);
  await q('#paper .image-missing').click({button:'right'});
  assert.equal(await q('#picture-menu').getByText(/改用/).count(),0);
});
