import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.outbox=[];
    window.ipc={postMessage:raw=>outbox.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(()=>rillNative({type:'opened',name:'稿件.md',documentId:13,size:0,text:''}));
  await f.fill('保留草稿🙂');
  await f.evaluate(el=>el.setSelectionRange(2,4,'backward'));
  const sent=()=>p.evaluate(()=>outbox.filter(m=>m.op==='switchWindow'));
  const rows=[
    {key:'w1',name:'草稿.md',dirty:true,active:true},
    {key:'w3',name:'同名.md',active:false},
    {key:'w2',name:'同名.md',active:false,saving:true},
    {key:'w4',name:'<img src=x>'.repeat(100),active:false}
  ];
  const reply=serial=>p.evaluate(data=>rillWindows(data),{serial,rows});
  await k.press('Control+Tab');
  await k.press('Control+Shift+Tab');
  assert.deepEqual(await sent(),[
    {op:'switchWindow',action:'cycle',backward:false,documentId:13},
    {op:'switchWindow',action:'cycle',backward:true,documentId:13}
  ]);
  await q('#recent-open').click();
  await p.evaluate(()=>rillNative({type:'recents',rows:[]}));
  await q('#recent-windows').click();
  const first=(await sent()).at(-1);
  assert.equal(first.action,'list');
  await k.press('Escape');
  await p.evaluate(()=>rillNative({type:'menu',command:'windows'}));
  const next=(await sent()).at(-1);
  assert.notEqual(next.serial,first.serial);
  const items=q('#window-list section button');
  await reply(first.serial);
  assert.equal(await items.count(),0);
  await reply(next.serial);
  assert.equal(await items.count(),4);
  assert.equal(await q('#window-list img').count(),0);
  assert.ok(await q('#window-list').evaluate(el=>el.clientWidth>=el.scrollWidth));
  assert.match(await items.first().innerText(),/未保存/);
  assert.equal(await q('#window-list section button:focus small').innerText(),'窗口 3');
  await k.press('ArrowDown');
  await k.press('Enter');
  assert.deepEqual((await sent()).at(-1),{op:'switchWindow',action:'focus',key:'w2',documentId:13});
  await p.evaluate(()=>rillWindows({message:'所选窗口已关闭'}));
  assert.match(await q('#toast').innerText(),/已关闭/);
  assert.equal(await f.inputValue(),'保留草稿🙂');
  assert.deepEqual(await f.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]),[2,4,'backward']);
  assert.ok(await p.evaluate(()=>dirty&&documentId===13&&!outbox.some(m=>['open','new','save','openEntry'].includes(m.op))));
},{width:344,height:620});

await test(async(p,k,f,q)=>{
  assert.equal(await p.evaluate(()=>typeof window.rillWindows),'undefined');
  assert.equal(await p.evaluate(()=>document.body.dispatchEvent(new KeyboardEvent('keydown',{
    key:'Tab',ctrlKey:true,bubbles:true,cancelable:true
  }))),true);
});
