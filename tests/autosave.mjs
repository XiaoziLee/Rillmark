import {test} from './browser.mjs';
import assert from 'node:assert/strict';

async function desktop(p){
  await p.clock.install();
  await p.addInitScript(()=>{
    window.requests=[];
    window.ipc={postMessage:raw=>requests.push(JSON.parse(raw))};
  });
  const reload=async()=>{
    await p.reload();
    await p.waitForSelector('body[data-ready]');
  };
  await reload();
  return {
    reload,
    reply:info=>p.evaluate(info=>rillNative(info),info),
    sent:op=>p.evaluate(op=>requests.filter(m=>m.op===op),op),
    tick:seconds=>p.clock.fastForward(seconds*1000),
    configure:async id=>{
      await p.locator('#view').click();
      await p.locator('#autosave-'+id).click();
      await p.keyboard.press('Escape');
    }
  };
}

await test(async(p,k,f,q)=>{
  await q('#view').click();
  assert.equal(await q('#autosave-options').count(),0);
  const {reply,sent,tick,configure,reload}=await desktop(p);
  const open={type:'opened',documentId:1,size:0,name:'未命名.md',text:''};
  await reply(open);
  await f.fill('第一段');
  await tick(1000);
  assert.equal((await sent('save')).length,0);
  assert.equal((await sent('draft')).at(-1).text,'第一段');
  await configure(5);
  await tick(240);
  await f.fill('持续输入');
  await tick(57);
  assert.equal((await sent('save')).length,0);
  await tick(4);
  assert.deepEqual(await sent('save'),[{op:'save',documentId:1,text:'持续输入'}]);
  await f.fill('回执前又有输入');
  await reply({type:'folderError',message:'文件夹不可读'});
  await reply({type:'openingFile',id:8});
  await reply({type:'cancelled'});
  await k.press('Control+s');
  await tick(301);
  assert.equal((await sent('save')).length,1);
  await reply({type:'saved',name:open.name});
  assert.match(await q('#name').textContent(),/•/);
  await tick(1);
  assert.equal((await sent('draft')).at(-1).text,'回执前又有输入');
  await tick(300);
  assert.equal((await sent('save')).at(-1).text,'回执前又有输入');
  await reply({type:'saved',name:open.name});
  assert.match(await q('#toast').textContent(),/已自动保存/);
  await tick(901);
  assert.equal((await sent('save')).length,2);
  await reload();
  await q('#view').click();
  assert.equal(await q('#autosave-5').getAttribute('aria-pressed'),'true');
  await k.press('Escape');
  await reply({...open,documentId:2,text:'\ufeff行一\r\n行二',size:17});
  await q('#paper p').first().click();
  await f.fill('更改\r\n行二');
  await tick(301);
  assert.deepEqual(await sent('save'),[{op:'save',documentId:2,text:'\ufeff更改\r\n行二'}]);
  await reply({type:'error',message:'磁盘文件已变更'});
  assert.match(await q('#toast').textContent(),/自动保存已暂停.*磁盘文件已变更/);
  await f.fill('不应覆盖原件');
  await configure(1);
  await tick(305);
  assert.equal((await sent('save')).length,1);
  assert.match(await q('#name').textContent(),/•/);
  await q('#save-as').click();
  await reply({type:'cancelled'});
  await tick(61);
  assert.equal((await sent('save')).length,1);
  await q('#save-as').click();
  await reply({type:'saved',name:'新副本.md'});
  await f.fill('写入副本');
  await tick(61);
  assert.equal((await sent('save')).length,2);
  await reply({type:'saved',name:'新副本.md'});
  await f.fill('关闭后不再写');
  await configure(0);
  await tick(301);
  assert.equal((await sent('save')).length,2);
});

await test(async(p,k,f,q)=>{
  const {reply,sent,tick,configure}=await desktop(p);
  await configure(1);
  await f.fill('初始文档');
  await tick(61);
  await reply({type:'opened',name:'未命名.md',documentId:3,text:''});
  await f.fill('新建文件');
  await tick(61);
  await reply({type:'opened',name:'恢复副本.md',documentId:4,size:6,text:'原文',recovered:true});
  await tick(61);
  assert.deepEqual(await sent('save'),[]);
  assert.deepEqual(await sent('saveAs'),[]);
  await q('#save').click();
  await reply({type:'cancelled'});
  await tick(61);
  assert.equal((await sent('save')).length,1);
  await q('#save').click();
  await reply({type:'saved',name:'副本.md'});
  await q('#paper p').first().click();
  await f.fill('编辑副本');
  await f.dispatchEvent('compositionstart');
  await tick(61);
  assert.equal((await sent('save')).length,2);
  await f.dispatchEvent('compositionend');
  await tick(2);
  assert.equal((await sent('save')).at(-1).text,'编辑副本');
  await reply({type:'saved',name:'副本.md'});
  await f.fill('作废');
  await tick(50);
  await q('#open').click();
  await tick(12);
  assert.equal((await sent('save')).length,3);
  await reply({type:'opened',name:'副本.md',documentId:5,size:0,text:''});
  await reply({type:'saved',name:'过期.md'});
  assert.equal(await q('#name').textContent(),'副本.md');
  await f.fill('新文稿');
  await tick(11);
  assert.equal((await sent('save')).length,3);
  await q('#view').click();
  await q('#readonly-mode').click();
  await tick(62);
  assert.equal((await sent('save')).length,3);
  await q('#view').click();
  await q('#readonly-mode').click();
  await tick(61);
  assert.deepEqual((await sent('save')).at(-1),{op:'save',documentId:5,text:'新文稿'});
});
await test(async(p,k,f,q)=>{
  const {reply,sent,tick,configure,reload}=await desktop(p);
  const open={type:'opened',large:true,name:'长文.md',documentId:7,size:40*65536+6,
    page:0,offset:0,next:65536,text:'\ufeff甲\r\n\r\n'+'正文\n\n'.repeat(7000)};
  await reply(open);
  await k.press('Control+Home');
  await f.fill('第一稿');
  await configure(1);
  await tick(61);
  assert.deepEqual(await sent('savePages'),[]);
  assert.equal((await sent('draftPages')).at(-1).patches[0].text,open.text.replace('甲','第一稿'));
  await configure('large');
  await tick(59);
  await f.fill('第二稿');
  await tick(1);
  assert.deepEqual(await sent('savePages'),[]);
  await tick(3);
  const raw=open.text.replace('甲','第二稿');
  const request={op:'savePages',asNew:false,documentId:7,page:0,patches:[
    {page:0,original:open.text,text:raw}
  ]};
  assert.deepEqual(await sent('savePages'),[request]);
  assert.ok(!await f.isEditable()&&await q('#open').isDisabled());
  await reply({type:'folderError',message:'其他请求'});
  await reply({type:'saved',name:'无关的文件名.md'});
  await tick(61);
  assert.ok(!await f.isEditable());
  assert.equal((await sent('savePages')).length,1);
  await reply({type:'error',message:'磁盘文件已变更'});
  assert.ok(await f.isEditable());
  assert.equal(await f.inputValue(),'第二稿');
  await tick(120);
  assert.equal((await sent('savePages')).length,1);
  await q('#save-as').click();
  assert.deepEqual((await sent('savePages')).at(-1),{...request,asNew:true});
  await reply({...open,saved:true,documentId:8,text:raw,name:'另存.md'});
  await k.press('Control+Home');
  await f.fill('第三稿');
  await tick(61);
  assert.equal((await sent('savePages')).at(-1).documentId,8);
  await reply({...open,saved:true,documentId:9,text:open.text.replace('甲','第三稿'),name:'另存.md'});
  assert.match(await q('#toast').textContent(),/已自动保存/);
  assert.equal(await p.evaluate(()=>pageEdits.size),0);
  assert.equal(await q('#name').textContent(),'另存.md');
  await reload();
  await reply({...open,recovered:true,patches:[{...open,original:open.text,text:raw}]});
  await q('#view').click();
  assert.equal(await q('#autosave-large').getAttribute('aria-pressed'),'true');
  assert.match(await q('#autosave-note').textContent(),/恢复副本/);
  await k.press('Escape');
  await tick(120);
  assert.deepEqual(await sent('savePages'),[]);
  await q('#save').click();
  assert.deepEqual(await sent('savePages'),[{...request,asNew:true}]);
  await reply({type:'cancelled'});
  await tick(120);
  assert.equal((await sent('savePages')).length,1);
  assert.equal((await sent('save')).length,0);
  await configure(0);
  await q('#view').click();
  assert.ok(await q('#autosave-large').isDisabled());
  assert.equal(await q('#autosave-large').getAttribute('aria-pressed'),'false');
});
console.log('Desktop timed saves, drafts, conflicts, large file locks, recovery and snapshot isolation OK');
