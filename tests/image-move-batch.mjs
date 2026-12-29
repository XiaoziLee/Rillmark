import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(8000);
  const network=[];p.on('request',r=>{if(/^https?:/i.test(r.url()))network.push(r.url())});
  await p.addInitScript(()=>{
    window.moves=[];
    window.ipc={postMessage:s=>{
      const m=JSON.parse(s);
      if(m.op==='movePicture')moves.push(m);
      if(m.op==='image'&&m.path!=='slow.png'){
        const url=m.path==='bad.png'?null:document.createElement('canvas').toDataURL();
        queueMicrotask(()=>rillNative({type:'image',base:m.base,path:m.path,url}));
      }
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const source='---\ntypora-copy-images-to: ./配 图\n---\n\n🦀 ![图](图%20一.png "说明")\n\n'+
    '<img src="./图 一.png" alt="小图" width="50%">\n\n![乙](./章节/图二.png)\n\n'+
    '![远](https://example.org/a.png)\n\n![跳过](../跳过.png)\n\n`![代码](图%20一.png)`';
  const next=source.replace('图%20一.png','<./配 图/图 一.png>').replace('src="./图 一.png"','src="./配 图/图 一.png"')
    .replace('./章节/图二.png','<./配 图/图二.png>');
  const box=q('#move-picture-batch'),field=box.locator('input[type=text]'),go=box.locator('[type=submit]');
  const open=text=>p.evaluate(text=>rillNative({type:'opened',documentId:5,name:'本稿.md',text}),text);
  const choose=async()=>{await q('#view').click();await q('#move-images').click();await box.waitFor()};
  const count=()=>p.evaluate(()=>moves.length);
  const value=()=>p.evaluate(()=>state.text);
  const sent=n=>p.waitForFunction(n=>moves.length===n,n);
  const reply=data=>p.evaluate(data=>rillNative({type:'pictureMoved',id:moves.at(-1).id,...data}),data);
  await open(source);await choose();
  assert.match(await box.locator('output').innerText(),/移动 2 张.*3 处/);
  assert.equal(await field.inputValue(),'配 图');
  assert.equal(await box.locator('[type=checkbox]').count(),2);
  await field.fill('../越界');assert.ok(await go.isDisabled());
  await field.fill('配 图');await go.click();await sent(1);
  assert.equal(await value(),source);
  const packet=await p.evaluate(()=>moves[0]);
  assert.deepEqual([packet.action,packet.documentId],['moveBatch',5]);
  assert.deepEqual(packet.items.map(x=>[x.source,x.destination]),[
    ['图%20一.png','./配 图/图 一.png'],['./章节/图二.png','./配 图/图二.png']]);
  assert.ok(packet.items.every(x=>x.data.startsWith('data:image/png;base64,')));
  await reply({cancelled:true});assert.equal(await value(),source);
  await choose();await go.click();await sent(2);await reply({message:'目标已存在'});assert.equal(await value(),source);
  await choose();await go.click();await sent(3);
  await reply({id:packet.id,token:6});assert.equal(await value(),source);
  await reply({token:7});assert.equal(await value(),next);
  await k.press('Control+z');await sent(4);
  assert.deepEqual(await p.evaluate(()=>[moves.at(-1).action,moves.at(-1).token]),['undoBatch',7]);
  await reply({token:7});assert.equal(await value(),source);
  await k.press('Control+Shift+z');await sent(5);
  assert.equal(await p.evaluate(()=>moves.at(-1).action),'redoBatch');
  await reply({token:7});assert.equal(await value(),next);
  await open('![甲](a/图.png)\n\n![乙](b/图.png)');await choose();
  assert.ok(await go.isDisabled());assert.match(await box.innerText(),/同名/);
  await box.locator('[type=checkbox]').first().uncheck();assert.ok(await go.isEnabled());
  await k.press('Escape');
  await open('![坏](bad.png)');await choose();await go.click();await box.getByText(/尚未移动/).waitFor();
  await k.press('Escape');assert.equal(await count(),5);
  await open('![等](slow.png)');await choose();await go.click();
  await open('新文稿');assert.equal(await box.count(),0);
  assert.equal(await value(),'新文稿');assert.equal(await count(),5);
  assert.deepEqual(network,[]);
});
console.log('Reviewed batch move retains titles and widths, aliases, mixed paths, failures, grouped undo and redo OK');
