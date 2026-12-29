import {test} from './browser.mjs';
import assert from 'node:assert/strict';

function file(name,key,folder=false){return {name,key,folder}}
function folder(key,entries,root=false){return {type:'folder',key,name:key,root,entries,stamp:'1'}}
async function host(p,q){
  await p.addInitScript(()=>{
    window.outbox=[];
    window.ipc={postMessage:raw=>outbox.push(JSON.parse(raw))};
  });
  await p.reload();
  await q('body[data-ready]').waitFor();
  await p.clock.install();
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const tick=async()=>{
    await p.clock.fastForward(1450);
    const watches=await p.evaluate(()=>{
      const polls=outbox.filter(req=>req.op==='watchFolder');
      window.outbox=outbox.filter(req=>req.op!=='watchFolder');
      return polls;
    });
    assert.ok(watches.length<=1);
    return watches[0];
  };
  const next=async key=>{
    for(let i=0;i<8;i++){
      const job=await tick();
      if(!job)continue;
      if(job.key===key)return job;
      await reply({type:'folder',watch:job.id,key:job.key,unchanged:true});
    }
    assert.fail('No poll for '+key);
  };
  await q('#workspace').click();
  return {reply,tick,next};
}
await test(async(p,k,f,q)=>{
  const {reply,tick,next}=await host(p,q);
  const item=name=>q('#workspace-tree').getByTitle(name,{exact:true});
  const same='同名.md',left=file('甲','a',true),right=file('乙','b',true);
  const one=file(same,'a1'),two=file(same,'b1');
  const root=folder('root',[left,right],true);
  await reply(root);
  for(const [dir,child] of [[left,one],[right,two]]){
    await item(dir.name).click();
    await reply(folder(dir.key,[child]));
  }
  await reply({type:'opened',text:'正文',documentId:7,name:same,entryKey:'b1'});
  await q('#paper p').click();
  await f.fill('未保存的草稿');
  await f.evaluate(el=>el.setSelectionRange(2,5,'backward'));
  const identity=await item('乙/同名.md').elementHandle();
  const first=await tick();
  assert.deepEqual(first,{op:'watchFolder',key:'root',id:first.id,stamp:'1',documentId:7});
  assert.equal(await tick(),undefined,'only one background listing may be pending');
  assert.ok(await q('#workspace-refresh').isEnabled());
  await reply({type:'folder',watch:first.id,key:first.key,unchanged:true});
  assert.ok(await identity.evaluate(el=>el.isConnected));
  const second=await next('a');
  await reply({...folder('a',[file('改名.md','a2')]),watch:second.id,activeKey:'b1',stamp:'2'});
  assert.ok(await item('甲/改名.md').isVisible());
  assert.equal(await item('甲/同名.md').count(),0);
  assert.equal(await item('乙/同名.md').getAttribute('aria-current'),'page');
  assert.deepEqual(await f.evaluate(el=>[el===document.activeElement,el.selectionStart,el.selectionEnd,el.selectionDirection]),
    [true,2,5,'backward']);
  await q('#workspace-filter').fill('同名');
  const changed=await next('root');
  await reply({...root,entries:[right,left,file('同名.md','r1')],watch:changed.id,stamp:'3',activeKey:'b1'});
  assert.equal(await q('#workspace-filter').inputValue(),'同名');
  assert.equal(await q('.workspace-file').count(),2);
  assert.ok(await item('乙/同名.md').isVisible());
  await q('#workspace-filter').fill('');
  assert.ok(await item('甲/改名.md').isVisible());
  const moved=await next('b');
  await reply({...folder('b',[]),watch:moved.id,activeKey:null});
  assert.equal(await q('.workspace-file[aria-current]').count(),0);
  assert.deepEqual(await p.evaluate(()=>[state.name,state.text,dirty,fileInfo.entryKey]),
    [same,'未保存的草稿',true,null]);
  const old=await next('root');
  await q('#workspace-choose').click();
  assert.equal(await tick(),undefined);
  await reply(folder('other',[file('其他.md','x')],true));
  await reply({...root,watch:old.id});
  assert.ok(await item('其他.md').isVisible());
  await q('#workspace-add').click();
  assert.equal(await tick(),undefined,'an open modal defers polling');
  await k.press('Escape');
  const failed=await next('other');
  await reply({type:'folder',watch:failed.id,failed:true});
  assert.match(await q('#workspace-note').innerText(),/重试/);
  assert.ok(await item('其他.md').isVisible());
  const refresh=await next('other');
  await item('其他.md').click();
  await reply({type:'folder',watch:refresh.id,failed:true});
  assert.ok(await p.evaluate(()=>switching));
  await reply({type:'cancelled'});
  assert.equal(await f.inputValue(),'未保存的草稿');
  await q('#workspace-close').click();
  assert.equal(await tick(),undefined,'hidden tree stops polling');
});

await test(async(p,k,f,q)=>{
  const {reply,next}=await host(p,q);
  const many=Array.from({length:5000},(_,i)=>file('笔记'+i+'.md','n'+i));
  const root=folder('r',many,true);
  await reply({...root,truncated:true});
  assert.equal(await q('.workspace-file').count(),200);
  const first=await next('r');
  await reply({...root,truncated:true,watch:first.id,stamp:'2'});
  assert.equal(await q('.workspace-file').count(),200);
  assert.match(await q('#workspace-note').innerText(),/5,000/);
  await q('#workspace-modes button').last().click();
  const update=await next('r');
  await reply({...folder('r',[file('新目录','child',true),file('新文章.md','i')],true),watch:update.id});
  assert.equal(await q('#workspace-modes button').last().getAttribute('aria-pressed'),'true');
  const adding=await next('child');
  assert.equal(adding.stamp,undefined);
  await reply({...folder('child',[file('新文章.md','j')]),watch:adding.id});
  assert.equal(await q('.workspace-file').count(),2);
  assert.equal(await q('#workspace-tree').getByTitle('新目录/新文章.md',{exact:true}).count(),1);
  const late=await next('r');
  await q('#workspace-refresh').click();
  await reply({...root,watch:late.id});
  assert.equal(await q('.workspace-file').count(),2);
  await reply(folder('r',[file('手动刷新.md','manual')],true));
  assert.equal(await q('.workspace-file').count(),1);
  assert.equal(await q('.workspace-file').innerText(),'手动刷新.md');
  const firstCheck=await next('r');
  assert.equal(firstCheck.stamp,'1');
  await reply({type:'folder',watch:firstCheck.id,key:'r',unchanged:true});
  // Slow or coarse filesystems can keep the same directory timestamp.
  // A periodic forced listing still discovers the changed item.
  await p.clock.fastForward(32000);
  const forced=await next('r');
  assert.equal(forced.stamp,undefined);
  await reply({...folder('r',[file('外部改名.md','renamed')],true),watch:forced.id});
  assert.equal(await q('.workspace-file').innerText(),'外部改名.md');
});
