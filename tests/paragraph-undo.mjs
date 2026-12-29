import assert from 'node:assert/strict';
import {browserType,test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const original='\ufeff# 章节\r\n\r\n内容🌏\n\n## 下章\r\r末行\r\n';
  await p.evaluate(text=>loadFile({name:'回到原文.md',text}),original);
  const capture=()=>p.evaluate(()=>{
    window.__field=active.field;
    window.__previous=blocks.map(b=>({node:b.node,start:b.start,end:b.end}));
  });
  async function pristine(){
    assert.deepEqual(await p.evaluate(()=>[
      serialized(),dirty,active.field===__field,document.activeElement===__field,
      blocks.length===__previous.length&&blocks.every(({node,start,end},i)=>
        node===__previous[i].node&&node.isConnected&&start===__previous[i].start&&end===__previous[i].end)
    ]),[original,false,true,true,true]);
  }
  await q('#outline').click();await q('#outline-pin').click();
  await q('#paper p').first().click();
  await capture();
  await f.fill('### 加入大纲');
  await p.waitForFunction(()=>document.querySelectorAll('.outline-title').length===3);
  await k.press('Control+z');
  await pristine();
  assert.equal(await f.inputValue(),'内容🌏');
  await p.waitForFunction(()=>document.querySelectorAll('.outline-title').length===2&&!document.querySelector('.outline-list').inert);
  assert.deepEqual(await q('.outline-title').allTextContents(),['章节','下章']);
  await k.press('Escape');
  await q('#paper p').last().click();
  await capture();
  await f.evaluate(el=>el.setSelectionRange(el.value.length,el.value.length));
  await k.type('abc');
  await k.press('Control+z');
  await pristine();
  assert.equal(await f.inputValue(),'末行');
  await k.press('Control+y');
  assert.equal(await p.evaluate(()=>serialized()),original.replace('末行','末行abc'));
  await k.press('Control+z');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[original,false]);
});

await test(async(p,k,f,q)=>{
  const original='开始\n\n中间文字 🌐\n\n末尾';
  await p.evaluate(text=>loadFile({name:'输入法.md',text}),original);
  await q('#paper p').nth(1).click();
  await f.evaluate(el=>{window.__typed=el;el.setSelectionRange(0,2,'backward')});
  const client=browserType.name()==='chromium'?await p.context().newCDPSession(p):null;
  if(client)await client.send('Input.imeSetComposition',{text:'zhong',selectionStart:5,selectionEnd:5});
  else await f.dispatchEvent('compositionstart');
  await f.evaluate(el=>el.dispatchEvent(new InputEvent('beforeinput',{inputType:'historyUndo',bubbles:true,cancelable:true})));
  assert.deepEqual(await p.evaluate(()=>[state.text,composing,dirty]),[original,true,false]);
  if(client)await client.send('Input.insertText',{text:'中文'});
  else{
    await f.evaluate(el=>el.setRangeText('中文',0,2,'end'));
    await f.dispatchEvent('compositionend');
  }
  assert.equal(await f.inputValue(),'中文文字 🌐');
  await k.press('Control+z');
  assert.deepEqual(await p.evaluate(()=>[serialized(),active.field===__typed,...selection()]),[original,true,0,2]);
  await k.press('Control+y');
  assert.equal(await f.inputValue(),'中文文字 🌐');
  await k.press('Escape');
  await q('#paper p').first().click();
  await f.fill('新开头');
  await k.press('Control+z');
  assert.equal(await p.evaluate(()=>state.text),original.replace('中间','中文'));
  await k.press('Control+z');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[original,false]);
  await k.press('Control+y');await k.press('Control+y');
  assert.equal(await p.evaluate(()=>state.text),original.replace('中间','中文').replace('开始','新开头'));
  await k.press('Control+/');
  await k.press('Control+z');await k.press('Control+z');
  assert.equal(await f.inputValue(),original);
});

await test(async(p,k,f,q)=>{
  const original='未改首段\n\n下一段';
  await p.evaluate(text=>loadFile({name:'批量.md',text}),original);
  await q('#paper p').first().click();
  await f.fill('中间版本');
  await f.fill('## 标题\n\n新段落');
  // This intermediate result differs from the cached source. It must use
  // normal rendering rather than restoring the very first preview.
  await k.press('Control+z');
  assert.equal(await f.inputValue(),'中间版本');
  await k.press('Escape');
  assert.deepEqual(await q('#paper p').allTextContents(),['中间版本','下一段']);
  await q('#paper p').last().click();
  await k.press('Control+z');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[original,false]);
});
console.log('Exact undo retains the active paragraph and source offsets, with normal fallback across histories');
