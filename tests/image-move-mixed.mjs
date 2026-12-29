import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(12000);
  const png=await p.evaluate(()=>document.createElement('canvas').toDataURL());
  const hits=[];
  await p.route('https://**/*',route=>{
    const url=route.request().url();
    hits.push(url);
    return route.fulfill({status:url.includes('/bad')?404:200,contentType:'image/png',
      headers:{'access-control-allow-origin':'*'},body:Buffer.from(png.split(',')[1],'base64')});
  });
  await p.addInitScript(data=>{
    window.moves=[];window.copies=[];
    window.ipc={postMessage:s=>{
      const m=JSON.parse(s);
      if(m.op==='image')queueMicrotask(()=>rillNative({type:'image',base:m.base,path:m.path,url:data}));
      if(m.op==='movePicture')moves.push(m);
      if(m.op==='copyImage'){
        copies.push(m);
        const reply=()=>rillNative({type:'imageCopy',id:m.id,...(window.fail===copies.length?
          {message:'目录只读'}:{relative:'./'+m.folder+'/'+m.name})});
        if(window.hold)window.delayedCopy=reply;
        else queueMicrotask(reply);
      }
    }};
  },png);
  await p.reload();await q('body[data-ready]').waitFor();
  const link='https://images.invalid/art.png',other='https://other.invalid/skip.png';
  const source='![本地](副本1-a.png "题注")\n\n![内嵌]('+png+')\n\n![在线]('+link+')\n\n'+
    '<img src="'+link+'" width="50%">\n\n![略]('+other+')\n\n`![例]('+link+')`';
  const box=q('#move-picture-batch'),selected=box.locator('details input'),go=box.locator('[type=submit]');
  const open=async (text=source)=>{
    await p.evaluate(text=>{
      window.moves.length=0;window.copies.length=0;window.fail=0;window.hold=false;
      rillNative({type:'opened',name:'混合.md',text,documentId:11});
    },text);
    await q('#view').click();await q('#move-images').click();
    await box.locator('summary').click();await selected.first().waitFor();
    assert.equal(await box.locator('details input:checked').count(),0);
    await selected.first().check();
    if(await selected.count()>1)await selected.nth(1).check();
  };
  const before=async()=>p.evaluate(()=>[state.text,moves.length,copies.length,dirty]);
  const wait=n=>p.waitForFunction(n=>moves.length===n,n);
  const reply=data=>p.evaluate(data=>rillNative({type:'pictureMoved',id:moves.at(-1).id,...data}),data);
  await open();
  assert.deepEqual(hits,[]);
  assert.match(await box.locator('output').innerText(),/移动 1 张原图.*另存 2 张.*4 处/);
  await go.click();await wait(1);
  assert.deepEqual(hits,[link]);
  assert.deepEqual(await before(),[source,1,2,false]);
  const [moved,written]=await p.evaluate(()=>[moves[0],copies]);
  assert.equal(moved.items.length,1);
  assert.equal(moved.items[0].destination,'./assets/副本1-a.png');
  assert.deepEqual(written.map(x=>x.name),['副本2-内嵌.png','副本3-art.png']);
  assert.ok(written.every(x=>x.folder==='assets'&&x.data===png));
  const edited=source.replace('副本1-a.png','./assets/副本1-a.png').replace(png,'./assets/副本2-内嵌.png')
    .replace(link,'./assets/副本3-art.png').replace(link,'./assets/副本3-art.png');
  await reply({token:39});assert.deepEqual(await before(),[edited,1,2,true]);
  for(const [key,n,action,text] of [['z',2,'undoBatch',source],['y',3,'redoBatch',edited]]){
    await k.press('Control+'+key);await wait(n);
    assert.deepEqual(await p.evaluate(()=>[moves.at(-1).action,moves.at(-1).token]),[action,39]);
    await reply({token:39});assert.deepEqual(await before(),[text,n,2,text===edited]);
  }
  await open();await go.click();await wait(1);await reply({cancelled:true});
  assert.deepEqual(await before(),[source,1,2,false]);
  assert.match(await q('#toast').textContent(),/保留 2 份副本/);
  await open(source.replaceAll(link,'https://images.invalid/bad.png'));
  await go.click();await box.getByText(/尚未移动/).waitFor();
  assert.deepEqual((await before()).slice(1),[0,0,false]);await k.press('Escape');
  await open();await p.evaluate(()=>window.fail=2);await go.click();
  await box.getByText(/目录只读.*保留 1 份/).waitFor();
  assert.deepEqual(await before(),[source,0,2,false]);assert.ok(await go.isDisabled());
  await k.press('Escape');
  await open();await p.evaluate(()=>window.hold=true);await go.click();
  await p.waitForFunction(()=>!!window.delayedCopy);
  await k.press('Escape');await p.evaluate(()=>delayedCopy());
  assert.deepEqual(await before(),[source,0,1,false]);
  const single='![图]('+png+')';
  await open(single);await go.click();await box.waitFor({state:'detached'});
  assert.deepEqual(await before(),['![图](./assets/副本1-图.png)',0,1,true]);
  await k.press('Control+z');assert.deepEqual(await before(),[single,0,1,false]);
  assert.ok(!hits.includes(other));
});
console.log('Mixed moves, consent, duplicate references, grouped history, collisions, rejected and late copy replies OK');
