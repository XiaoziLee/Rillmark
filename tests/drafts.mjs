import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.sent=[];
    window.ipc={postMessage:s=>window.sent.push(JSON.parse(s))};
  });
  await p.reload();
  await p.waitForSelector('body[data-ready]');
  const messages=op=>p.evaluate(op=>window.sent.filter(item=>item.op===op),op);
  await k.insertText('甲');
  await k.insertText('乙🪐');
  await p.waitForFunction(()=>sent.some(item=>item.op==='draft'));
  assert.deepEqual(await messages('draft'),[{op:'draft',text:'甲乙🪐'}]);
  await p.evaluate(()=>rillNative({type:'draftError',message:'临时目录不可写'}));
  await p.evaluate(()=>window.dispatchEvent(new Event('blur')));
  assert.deepEqual((await messages('draft')).map(m=>m.text),['甲乙🪐','甲乙🪐']);
  await k.insertText('丙');
  await p.evaluate(()=>window.dispatchEvent(new Event('blur')));
  assert.equal((await messages('draft')).at(-1).text,'甲乙🪐丙');
  await p.evaluate(()=>rillNative({type:'opened',name:'恢复副本.md',text:'\ufeff未保存\r\n',recovered:true}));
  assert.match(await q('#name').textContent(),/恢复副本.*•/);
  await q('#save').click();
  assert.equal((await messages('save')).at(-1).text,'\ufeff未保存\r\n');
  await p.evaluate(()=>rillNative({type:'saved',name:'我的副本.md'}));
  assert.doesNotMatch(await q('#name').textContent(),/•/);
  await p.evaluate(()=>rillNative({type:'opened',name:'large.md',text:'首段',large:true,page:0,offset:0,next:6,size:3000000}));
  await k.press('Control+Home');
  await f.fill('大文档已修改');
  await p.evaluate(()=>window.dispatchEvent(new Event('blur')));
  assert.equal((await messages('draft')).length,3);
  const snapshots=await messages('draftPages');
  assert.deepEqual(snapshots,[{op:'draftPages',page:0,active:[0],
    patches:[{page:0,original:'首段',text:'大文档已修改'}]}]);
});
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.sent=[];
    window.ipc={postMessage:s=>window.sent.push(JSON.parse(s))};
  });
  await p.reload();
  await p.waitForSelector('body[data-ready]');
  const messages=op=>p.evaluate(op=>window.sent.filter(item=>item.op===op),op);
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const flush=()=>p.evaluate(()=>window.dispatchEvent(new Event('blur')));
  const size=40*65536+9;
  const first={page:0,offset:0,next:65536,text:'\ufeff开头\r\n\r\n'+'正文\n\n'.repeat(6000)};
  const last={page:40,offset:40*65536,next:size,text:'旧末章\r\n'};
  const changes=[
    {...first,original:first.text,text:first.text.replace('开头','早期修改')},
    {...last,original:last.text,text:'新末章\r\n'}
  ];
  const opened={type:'opened',documentId:19,large:true,name:'恢复副本.md',size,
    recovered:true,patches:changes,...last};
  await reply(opened);
  await q('.flow-run').first().waitFor();
  assert.match(await q('#name').textContent(),/恢复副本.*•/);
  assert.equal(await p.evaluate(()=>pageEdits.size),2);
  await flush();
  assert.equal((await messages('draftPages')).length,0);
  await p.getByText('新末章',{exact:true}).click();
  await f.waitFor();
  assert.equal(await f.inputValue(),'新末章','the final CRLF must stay outside the edited field');
  await f.fill('副本再改');
  await p.waitForFunction(()=>sent.some(m=>m.op==='draftPages'));
  let update=(await messages('draftPages')).at(-1);
  assert.equal(update.documentId,19);
  assert.deepEqual(update.active,[0,40]);
  assert.deepEqual(update.patches,[{page:40,original:last.text,text:'副本再改\r\n'}]);
  await reply({type:'draftError',message:'暂存失败'});
  await flush();
  update=(await messages('draftPages')).at(-1);
  assert.deepEqual(update.patches.map(i=>i.page),[0,40]);
  await q('#save').click();
  const save=(await messages('savePages')).at(-1);
  assert.ok(save.asNew);
  assert.equal(save.patches[0].text,changes[0].text);
  await reply({type:'cancelled'});
  assert.match(await q('#name').textContent(),/•/);
  await reply({...last,type:'opened',documentId:20,name:'副本.md',large:true,size,saved:true});
  await flush();
  assert.equal(await p.evaluate(()=>pageEdits.size),0);
  assert.doesNotMatch(await q('#name').textContent(),/•/);
  assert.equal((await messages('draft')).length,0);
});
console.log('Draft debounce, recovery overlays, incremental changes, retry and copy-only save OK');
