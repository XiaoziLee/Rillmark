import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {coldEdge} from './helpers/mac-cold-edge.mjs';

await test(async(p,k,f,q)=>{
  const open=await coldEdge(p,q);
  const header='| 日期 | 事件 |\n| --- | ---: |';
  const last='| 重复 | 月🌙\\|光 |';
  const grid=n=>header+'\n'+'| 重复 | 月🌙\\|光 |\n'.repeat(n)+last;
  const cell=q('#paper .grid-editor input:focus');
  const expect=async(value,at,fragment)=>{
    assert.deepEqual(await p.evaluate(()=>{
      const f=document.activeElement,b=f.getBoundingClientRect(),s=scrollPane.getBoundingClientRect();
      return [f.matches('.grid-editor input'),f.value?.slice(-15),f.selectionStart,f.selectionEnd,
        !!active?.fragmentCell,b.bottom>s.top&&b.top<s.bottom,!!paper.querySelector('.context-pending')];
    }),[true,value,at,at,fragment,true,false]);
  };
  for(const [i,n] of [3,620].entries()){
    const tail='### 窗边\n\n> 月亮\n\n'+grid(n);
    await open(tail,i);
    await k.press('Meta+ArrowDown');
    await p.waitForFunction(()=>indexReply&&!flow.reading&&!!active?.field);
    assert.equal(await cell.count(),0);
    await p.evaluate(()=>indexReply());
    await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending')||active?.contextChecked);
    await expect('月🌙|光',5,!!i);
    assert.ok(await p.evaluate(()=>!dirty));
    await k.insertText('末');
    const edited=tail.slice(0,-2)+'末 |';
    assert.equal(await p.evaluate(()=>pageEdits.get(39)?.text),edited);
    await k.press('Backspace');
    assert.ok(await p.evaluate(()=>!dirty));
    await k.press('Meta+Home');
    await p.waitForFunction(()=>!flow.reading);
    assert.equal(await f.inputValue(),'Start.');
    await k.press('Meta+End');
    await p.waitForFunction(()=>!flow.reading);
    await expect('月🌙|光',5,!!i);
    await k.insertText('末');
    assert.equal(await p.evaluate(()=>pageEdits.get(39)?.text),edited);
  }
  for(const dense of [false,true]){
    const text=grid(1)+'\n\n'+'正文。\n\n'.repeat(dense?4100:1)+grid(2);
    await p.evaluate(text=>rillNative({type:'opened',text,name:'头尾.md',documentId:87}),text);
    await k.press('Meta+Home');await expect('日期',0,false);
    await k.press('Meta+ArrowDown');await expect('月🌙|光',5,false);
    await k.insertText('春');
    assert.equal(await p.evaluate(()=>serialized()),text.slice(0,-2)+'春 |');
    await k.press('Meta+ArrowUp');await expect('日期',0,false);
    await k.insertText('新');
    assert.equal(await p.evaluate(()=>serialized()),text.slice(0,-2).replace('日期','新日期')+'春 |');
  }
  // A manually selected source range must never be replaced by a
  // synthesized last cell as the background index completes.
  await open('### 月光\n\n'+grid(2),21);
  await k.press('Meta+End');await p.waitForFunction(()=>indexReply&&!flow.reading);
  await f.evaluate(el=>{window.held=el;el.setSelectionRange(1,7,'backward');indexReply()});
  await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending')||active?.contextChecked);
  assert.deepEqual(await p.evaluate(()=>[held===active.field,active.field===document.activeElement,
    held.selectionStart,held.selectionEnd,held.selectionDirection,!!paper.querySelector('h3'),dirty]),
    [true,true,1,7,'backward',true,false]);
},{width:810,height:530});
console.log('Mac first and last cell jumps edit the exact row in short and split tables, preserving escapes and deliberate source selections');
