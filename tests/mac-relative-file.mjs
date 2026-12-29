import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.outgoing=[];
    window.ipc={postMessage:s=>outgoing.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const dest='docs/图%20一.md#材料';
  const text='<p align="center"><a href="'+dest+'"><strong>图一</strong></a></p>\n\n'+
    '[附录](../资料/附录.txt) [无后缀](附录) [无效](..%2F外部.md)\n\n结尾';
  const open=()=>p.evaluate(()=>outgoing.filter(m=>m.op==='openLink'));
  const links=q('#paper a[role=link]');
  await reply({type:'opened',documentId:17,name:'单篇.md',text,size:180});
  assert.equal(await links.count(),2);
  await links.first().evaluate(a=>a.dispatchEvent(new MouseEvent('click',{metaKey:true})));
  assert.deepEqual(await open(),[]);
  await links.first().click();
  assert.equal(await f.inputValue(),text.split('\n\n')[0]);
  await k.press('Escape');
  await links.first().locator('strong').click({modifiers:['Meta']});
  assert.deepEqual(await open(),[{op:'openLink',documentId:17,destination:dest}]);
  await reply({type:'cancelled'});
  assert.deepEqual(await p.evaluate(()=>[serialized(),document.body.inert,dirty]),[text,false,false]);
  await links.last().press('Enter');
  assert.deepEqual((await open()).at(-1),{op:'openLink',documentId:17,destination:'../资料/附录.txt'});
  await reply({type:'openingFile',id:9});
  const target='# 图一\n\n## 材料\n\n花草';
  await reply({type:'opened',documentId:18,name:'图 一.md',size:33,text:target,linkedHeading:'材料'});
  assert.deepEqual(await p.evaluate(()=>[state.name,state.caret,document.body.inert]),['图 一.md',target.indexOf('##'),false]);
  await reply({type:'opened',name:'未命名.md',documentId:19,text});
  await links.first().click({modifiers:['Meta']});
  assert.match(await q('#toast').textContent(),/保存当前文稿/);
  assert.equal((await open()).length,2);
});
