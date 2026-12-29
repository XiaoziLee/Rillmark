import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.moves=[];
    window.ipc={postMessage:s=>{
      const m=JSON.parse(s);
      if(m.op==='movePicture')moves.push(m);
      if(m.op==='image'){
        const uri=document.createElement('canvas').toDataURL();
        queueMicrotask(()=>rillNative({type:'image',base:m.base,path:m.path,url:uri}));
      }
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const source='🦀 ![图](图%20一.png "说明")\n\n`![代码](图%20一.png)`\n\n<img src="./图 一.png" alt="小图" width="50%">\n\n![其他](图二.png)';
  const next='🦀 ![图](<./素材/新 图.png> "说明")\n\n`![代码](图%20一.png)`\n\n<img src="./素材/新 图.png" alt="小图" width="50%">\n\n![其他](图二.png)';
  const request=()=>p.evaluate(()=>moves.at(-1));
  const reply=info=>p.evaluate(i=>rillNative({type:'pictureMoved',id:moves.at(-1).id,...i}),info);
  const open=async()=>{
    await q('#paper img').first().click({button:'right'});
    await q('#picture-menu').getByText('移动或重命名原图…').click();
  };
  const field=q('#picture-move input'),submit=q('#picture-move [type=submit]');
  const text=()=>p.evaluate(()=>state.text);
  await p.evaluate(text=>rillNative({type:'opened',documentId:5,name:'本稿.md',text,size:200}),source);
  await open();
  assert.equal(await field.inputValue(),'图 一.png');
  assert.match(await q('#picture-move small').textContent(),/2 处/);
  for(const invalid of ['../图.png','/图.png','.文件/图.png','图.jpg','图 一.png']){
    await field.fill(invalid);await submit.click();
    assert.equal(await request(),undefined);
  }
  await field.fill('素材/新 图.png');await submit.click();
  const move=await request();
  assert.equal(move.documentId,5);assert.equal(move.action,'move');
  assert.equal(move.source,'图%20一.png');assert.equal(move.destination,'./素材/新 图.png');
  assert.match(move.data,/^data:image\/png;base64,/);
  await reply({cancelled:true});assert.equal(await text(),source);
  await open();await field.fill('素材/新 图.png');await submit.click();
  await reply({message:'名称已存在'});assert.equal(await text(),source);
  await open();await field.fill('素材/新 图.png');await submit.click();
  await reply({id:move.id,token:1});assert.equal(await text(),source);
  await reply({token:18});assert.equal(await text(),next);
  assert.equal(await q('#paper img').nth(1).getAttribute('width'),'50%');
  await k.press('Control+z');
  assert.equal((await request()).action,'undo');assert.equal((await request()).token,18);
  await reply({cancelled:true});assert.equal(await text(),next);
  await k.press('Control+z');await reply({token:18});assert.equal(await text(),source);
  await k.press('Control+Shift+z');assert.equal((await request()).action,'redo');
  await reply({token:18});assert.equal(await text(),next);
  await k.press('Control+z');
  await reply({message:'旧路径已存在 <img>'});
  const box=q('#picture-recovery');
  assert.equal(await box.locator('img').count(),0);
  assert.equal(await p.evaluate(()=>document.activeElement.textContent),'取消');
  await k.press('Enter');assert.equal(await text(),next);
  await k.press('Control+z');assert.equal((await request()).action,'undo');
  await reply({message:'图片在外部有改动'});
  await box.getByText('仅撤销正文').click();assert.equal(await text(),source);
  const count=await p.evaluate(()=>moves.length);
  await k.press('Control+Shift+z');assert.equal(await text(),next);
  await k.press('Control+z');assert.equal(await text(),source);
  assert.equal(await p.evaluate(()=>moves.length),count);
  await p.evaluate(text=>rillNative({type:'opened',documentId:7,name:'本稿.md',text,size:200}),source);
  await open();await field.fill('素材/新 图.png');await submit.click();await reply({token:19});
  await k.press('Control+z');await reply({message:'回执过期'});
  await p.evaluate(()=>rillNative({type:'opened',documentId:6,name:'另稿.md',text:'另一份文件'}));
  assert.equal(await box.count(),0);
  await reply({token:18});assert.equal(await text(),'另一份文件');
});
