import assert from 'node:assert/strict';
import {test} from './browser.mjs';

async function host(p){
  await p.addInitScript(()=>{
    window.messages=[];
    window.ipc={postMessage:raw=>{
      const item=JSON.parse(raw);
      messages.push(item);
      if(item.op==='readWindow'&&window.disk){
        const {id,documentId,first,count}=item;
        readWebPages(disk,first,count).then(pages=>rillNative({type:'windowData',id,documentId,pages}));
      }
    }};
  });
  await p.reload();await p.waitForSelector('body[data-ready]');
  return {
    open:data=>p.evaluate(data=>rillNative({type:'opened',size:new TextEncoder().encode(data.text).length,
      name:'稿件.md',...data}),data),
    last:()=>p.evaluate(()=>messages.filter(m=>m.op==='rememberSelection').at(-1)),
    position:()=>p.evaluate(()=>{
      const f=active.field;
      return [active.start+f.selectionStart,active.start+f.selectionEnd,f.selectionDirection,
        state.raw,dirty,document.activeElement===f];
    })
  };
}

await test(async(p,k,f,q)=>{
  const {open,last,position}=await host(p);
  const text='\ufeff# 标题\r\n\r\n片段🙂\r\n\r\n第二段\r\n';
  await open({text,documentId:45});
  await p.evaluate(()=>{draw(8,15,{keepRange:true});active.field.setSelectionRange(
    8-active.start,15-active.start,'backward')});
  await k.press('Control+Shift+t');
  const loc=await last();
  assert.deepEqual(loc,{op:'rememberSelection',documentId:45,start:{page:0,offset:8},end:{page:0,offset:15},
    backward:true,raw:false,large:false});
  await open({text:'另一个文稿',documentId:46});
  await open({text,documentId:47,reopened:true,position:loc});
  assert.deepEqual(await position(),[8,15,'backward',false,false,true]);
  assert.equal(await p.evaluate(()=>serialized()),text);
  await k.press('Control+/');
  await f.evaluate(el=>el.setSelectionRange(10,10));
  await q('#open').click();
  const caret=await last();
  assert.equal(caret.raw,true);
  assert.equal(caret.documentId,47);
  await open({text,documentId:48,reopened:true,position:caret});
  assert.deepEqual((await position()).slice(0,2),[10,10]);
  assert.ok(await p.evaluate(()=>state.raw&&!dirty));
  await open({text:'文件已变',documentId:49,reopened:true,positionStale:true});
  assert.ok(await p.evaluate(()=>!active&&!state.raw&&state.caret===0));
  assert.match(await q('#toast').textContent(),/文稿已改变/);
  // A corrupted or outdated UTF-16 location must never bisect an emoji.
  await open({text,documentId:50,reopened:true,position:{...loc,start:{page:0,offset:9}}});
  assert.equal(await f.count(),0);
  await open({text:'',documentId:51,recovered:true});
  await f.fill('不应记录');
  await p.evaluate(()=>closedPositions.capture());
  assert.ok((await last()).documentId<51);
});

await test(async(p,k,f,q)=>{
  const {open,position}=await host(p);
  const text='段落与中文。\n\n'.repeat(31000);
  const start=210005,end=210025;
  const saved={start:{page:0,offset:start},end:{page:0,offset:end},raw:false,backward:true,large:false};
  await open({text,reopened:true,position:saved,documentId:1});
  assert.ok(await p.evaluate(()=>state.dense));
  assert.deepEqual(await position(),[start,end,'backward',false,false,true]);
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),text.slice(start,end));
  assert.ok(await q('.flow-run').count()<30);
});

await test(async(p,k,f,q)=>{
  const {last}=await host(p);
  await p.evaluate(async()=>{
    window.disk=new File([('x'.repeat(62)+'\r\n').repeat(40*1024)],'分页.md');
    window.readAt=async(documentId,position)=>{
      const focus=position.backward?position.start:position.end;
      const info=await readWebPage(disk,focus.page);
      rillNative({type:'opened',...info,documentId,position,reopened:true});
    };
    await readAt(9,{start:{page:30,offset:3100},end:{page:30,offset:3104},backward:true,large:true,raw:true});
  });
  await p.waitForFunction(()=>!!active?.field&&flow.store.pieces.length===3);
  assert.deepEqual(await p.evaluate(()=>[flow.cursor(),flow.cursor(true),active.field.selectionDirection,state.raw,dirty]),
    [{page:30,offset:3100},{page:30,offset:3104},'backward',true,false]);
  await p.evaluate(()=>streamSelection.select({page:31,offset:8},{page:30,offset:64500}));
  await p.waitForFunction(()=>streamSelection.current?.data);
  await k.press('Control+Shift+t');
  const saved=await last();
  assert.deepEqual(saved.start,{page:30,offset:64500});
  assert.deepEqual(saved.end,{page:31,offset:8});
  await p.evaluate(saved=>readAt(10,saved),saved);
  await p.waitForFunction(()=>streamSelection.current?.data);
  assert.deepEqual(await p.evaluate(()=>[streamSelection.current.anchor,streamSelection.current.focus,
    streamSelection.current.data.text.length,dirty]),[saved.end,saved.start,20,false]);
  assert.ok(await p.evaluate(()=>messages.filter(m=>m.op==='readWindow').every(m=>m.first>=29&&m.count<=4)));
});
