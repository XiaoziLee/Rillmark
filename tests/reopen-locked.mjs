import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.messages=[];
    window.ipc={postMessage:raw=>{
      const msg=JSON.parse(raw);
      messages.push(msg);
      if(msg.op==='readWindow'&&window.disk){
        const {first,count,id,documentId}=msg;
        readWebPages(disk,first,count).then(pages=>rillNative({type:'windowData',id,documentId,pages}));
      }
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const text=Array.from({length:120},(_,i)=>'第 '+i+' 段 🐟').join('\r\n\r\n');
  const open=async(id,extra={})=>p.evaluate(m=>rillNative(m),{type:'opened',name:'阅读.md',documentId:id,text,size:Buffer.byteLength(text),...extra});
  const toggle=async()=>{await q('#view').click();await q('#readonly-mode').click()};
  const mark=()=>p.evaluate(()=>{
    closedPositions.capture();
    return messages.filter(m=>m.op==='rememberSelection').at(-1);
  });
  const locked=async()=>{
    assert.equal(await q('#view').textContent(),'只读');
    assert.ok(await p.evaluate(()=>!active&&state.readOnly&&!dirty&&!state.raw));
    await k.insertText('不可输入');
    assert.ok(await p.evaluate(()=>!dirty));
  };
  await open(1);
  await q('#paper p').first().click();
  await toggle();
  await q('#paper p').nth(62).evaluate(el=>el.scrollIntoView({block:'start'}));
  const loc=await mark();
  assert.ok(loc.readOnly&&!loc.raw&&loc.start.offset>300);
  assert.deepEqual(loc.start,loc.end);
  assert.equal(loc.documentId,1);
  assert.deepEqual(Object.keys(loc).sort(),['backward','documentId','end','large','op','raw','readOnly','start']);
  await open(2);assert.equal(await p.evaluate(()=>state.readOnly),false);
  await open(3,{reopened:true,position:loc});await locked();
  await q('#paper p').nth(62).evaluate(el=>{
    if(el.getBoundingClientRect().bottom<0||el.getBoundingClientRect().top>innerHeight)throw Error('reading anchor lost');
  });
  await toggle();
  const unlocked=await mark();
  assert.equal(unlocked.documentId,3);
  assert.ok(!unlocked.readOnly);
  await open(4,{reopened:true,positionStale:true,reopenReadOnly:true,text:'新版本'});
  await locked();
  await toggle();
  await q('#paper p').first().click();assert.ok(await f.isEditable());
  await p.evaluate(async()=>{
    window.disk=new File([('x'.repeat(62)+'\r\n').repeat(40*1024)],'长稿.md');
    window.openAt=async(id,position)=>{
      const info=await readWebPage(disk,position.start.page);
      rillNative({type:'opened',...info,documentId:id,position,reopened:true});
    };
    const point={page:30,offset:3150};
    await openAt(5,{start:point,end:point,backward:false,raw:false,large:true,readOnly:true});
  });
  await p.waitForFunction(()=>flow.store?.pieces.length>=2&&!flow.reading);
  await locked();
  const large=await mark();
  assert.ok(large.readOnly&&large.large&&large.start.page>=29);
  await open(6);
  await p.evaluate(at=>openAt(7,at),large);
  await locked();
  assert.equal(await p.evaluate(()=>fileInfo.page),large.start.page);
  await toggle();await k.press('Control+Home');await f.waitFor();
  assert.ok(await f.isEditable());
  console.log('Locked reading anchor reopens without an editor, stale coordinates are skipped and unlocking supersedes the hint');
});
