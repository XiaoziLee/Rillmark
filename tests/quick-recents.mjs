import assert from 'node:assert/strict';
import {test} from './browser.mjs';

const rows=[
  {key:'pin',name:'素材 <img src=x>',folder:true,pinned:true,parent:'固定'},
  {key:'a',name:'星球笔记.md',folder:false,parent:'甲'},
  {key:'b',name:'星球笔记.md',folder:false,parent:'乙'},
  {key:'c',name:'过期.md',folder:false,parent:'旧文'},
  {key:'d',name:'外部.txt',folder:false,parent:'甲'},
  {key:'e',name:'星球笔记.md',folder:false,parent:'排除'},
];

async function setup(p,platform='Win32'){
  await p.addInitScript(platform=>{
    Object.defineProperty(navigator,'platform',{value:platform});
    window.outbox=[];
    window.ipc={postMessage:text=>outbox.push(JSON.parse(text))};
    localStorage.setItem('rillmark.folderExclusions',JSON.stringify({hideText:true,rules:'排除/'}));
  },platform);
  await p.reload();await p.locator('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const sent=op=>p.evaluate(op=>outbox.filter(m=>m.op===op),op);
  return {sent,reply,recent:(data=rows)=>reply({type:'recents',rows:data})};
}

await test(async(p,k,f,q)=>{
  const {sent,reply,recent}=await setup(p);
  await reply({type:'opened',name:'自己的草稿.md',documentId:61,text:''});
  await f.fill('保留原稿');
  const search=q('#quick-open input'),items=q('#quick-matches [role=option]');
  const open=async()=>{
    await k.press('Control+p');
    assert.ok(await search.isVisible());
    assert.deepEqual((await sent('recents')).at(-1),{op:'recents',action:'list',documentId:61});
    await recent();
  };
  await open();
  assert.deepEqual(await sent('chooseFolder'),[]);
  assert.equal(await items.count(),4);
  assert.equal(await items.locator('img').count(),0);
  assert.equal(await q('#quick-matches [aria-selected=true] span').textContent(),'已固定');
  assert.ok(await q('#quick-open').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await search.fill('星笔');
  assert.deepEqual(await items.locator('small').allTextContents(),['甲/星球笔记.md','乙/星球笔记.md']);
  await search.fill('乙星记');
  await k.press('Enter');
  assert.deepEqual(await sent('openRecent'),[{op:'openRecent',key:'b',folder:false,documentId:61}]);
  await reply({type:'cancelled'});
  assert.equal(await f.inputValue(),'保留原稿');
  await open();
  await search.fill('过期');
  await k.press('Enter');
  await reply({type:'error',message:'已移动或移除'});
  assert.match(await q('#toast').innerText(),/移除/);
  assert.ok(await p.evaluate(()=>dirty&&!switching&&!document.body.inert));
  await open();
  await q('#quick-sources [data-source=pinned]').click();
  assert.equal(await items.count(),1);
  await k.press('Enter');
  assert.deepEqual((await sent('openRecent')).at(-1),{op:'openRecent',key:'pin',folder:true,documentId:61});
  await reply({type:'folder',root:true,name:'文库',key:'root',entries:[
    {name:'星球笔记.md',key:'workspace',folder:false},
    {name:'阅读.md',key:'chapter',folder:false},
    {name:'外部.txt',key:'skip',folder:false}
  ]});
  assert.equal(await f.inputValue(),'保留原稿');
  await q('#workspace-quick').click();
  assert.equal(await items.count(),2);
  await k.press('ArrowDown');
  await recent();
  assert.equal(await q('#quick-matches [aria-selected=true] strong').textContent(),'阅读.md');
  assert.equal(await items.count(),6);
  await search.fill('星记');
  assert.equal(await items.count(),3);
  await q('#quick-sources [data-source=workspace]').click();
  assert.equal(await items.count(),1);
  assert.equal(await items.locator('small').textContent(),'文库/星球笔记.md');
  await k.press('Enter');
  assert.deepEqual(await sent('openEntry'),[{op:'openEntry',key:'workspace',documentId:61}]);
  await reply({type:'cancelled'});
  assert.equal(await f.inputValue(),'保留原稿');
  await q('#recent-open').click();
  await recent();
  await q('#recent-quick').click();
  await reply({type:'recents',failed:true});
  assert.equal(await items.count(),2);
  assert.match(await q('#quick-open output').innerText(),/暂不可用/);
  await k.press('Escape');
  assert.equal(await f.inputValue(),'保留原稿');
},{width:345,height:550});

await test(async(p,k,f,q)=>{
  const {sent,reply,recent}=await setup(p,'MacIntel');
  const open=()=>k.press('Meta+Shift+o');
  const list=q('#quick-matches');
  await open();await k.press('Escape');await open();
  assert.equal((await sent('recents')).length,1);
  await recent([{name:'旧的.md',key:'1',parent:'旧',folder:false}]);
  assert.equal((await sent('recents')).length,2);
  assert.equal(await list.innerText(),'');
  await recent([{name:'新的.md',key:'2',parent:'新',folder:false}]);
  assert.doesNotMatch(await list.innerText(),/旧的/);
  await k.press('Enter');
  assert.deepEqual(await sent('openRecent'),[{op:'openRecent',key:'2',folder:false}]);
  await reply({type:'cancelled'});
  await open();await k.press('Escape');
  await q('#recent-open').click();
  await recent();
  assert.equal(await q('.recent-name').count(),rows.length);
  await k.press('Escape');
  await open();await recent([]);
  await q('#quick-folder').click();
  assert.deepEqual(await sent('chooseFolder'),[{op:'chooseFolder'}]);
  await reply({type:'cancelled'});
  assert.ok(await list.isHidden());
});

await test(async(p,k,f,q)=>{
  const {sent,reply,recent}=await setup(p);
  await q('#workspace').click();
  await reply({type:'folder',root:true,key:'w',name:'文库',entries:[
    {key:'sub',name:'子目录',folder:true}
  ]});
  const entries=[
    {name:'同名.md',parent:'外部/子目录',folder:false,key:'external'},
    {name:'同名.md',parent:'文库/子目录',folder:false,key:'here',relative:'子目录/同名.md'},
    {name:'隐藏.md',parent:'子目录',folder:false,key:'omit',relative:'排除/子目录/隐藏.md'}
  ];
  await k.press('Control+p');
  await recent(entries);
  await k.press('ArrowDown');
  const selected=q('#quick-matches [aria-selected=true]');
  assert.equal(await selected.locator('small').textContent(),'文库/子目录/同名.md');
  // The picker yields after the root listing. Deliver the simulated native
  // response only once the next directory has actually been requested.
  await p.waitForFunction(()=>outbox.some(m=>m.op==='listFolder'&&m.key==='sub'));
  await reply({type:'folder',root:false,key:'sub',name:'子目录',entries:[
    {key:'entry',name:'同名.md',folder:false}
  ]});
  await selected.getByText('工作区 · 最近').waitFor();
  assert.equal(await q('#quick-matches [role=option]').count(),2);
  assert.equal(await selected.locator('small').textContent(),'文库/子目录/同名.md');
  await k.press('Enter');
  assert.deepEqual(await sent('openEntry'),[{op:'openEntry',key:'entry'}]);
  await reply({type:'cancelled'});
  await k.press('Control+p');await recent(entries);
  await q('#quick-sources [data-source=recent]').click();
  await q('#quick-open input').fill('外部同名');
  assert.equal(await q('#quick-matches [role=option]').count(),1);
  await k.press('Enter');
  assert.deepEqual(await sent('openRecent'),[{op:'openRecent',key:'external',folder:false}]);
  await reply({type:'error',message:'失效'});
});
