import {browserType,test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  const sample=n=>'行号'+String(n).padStart(4,'0')+' **重点** 中文测试 🌐 markdown 0123456789';
  const text='\ufeff'+Array.from({length:2400},(_,n)=>sample(n)+(n%2?'\r\n\r\n':'\n\n')).join('');
  await p.evaluate(text=>{
    loadFile({name:'文稿.md',text});
    window.__sections=blocks.map(b=>b.node);
  },text);
  const click=n=>q('#paper > section').nth(n).locator('p').click({position:{x:16,y:12}});
  const check=async n=>{
    const result=await p.evaluate(()=>{
      const retained=__sections.filter((el,i)=>el.isConnected&&el===blocks[i].node);
      return [blocks.length,retained.length,blocks.indexOf(active?.block),document.activeElement===active?.field];
    });
    assert.deepEqual(result,[2400,n===-1?2400:2399,n,n!==-1]);
    if(n!==-1)assert.equal(await f.inputValue(),sample(n));
  };
  await click(0);await check(0);
  await click(1);await check(1);
  await click(0);await check(0);
  await f.evaluate(el=>el.setSelectionRange(el.value.length,el.value.length));
  await k.press('ArrowRight');await check(1);
  assert.equal(await f.evaluate(el=>el.selectionStart),0);
  await k.press('ArrowLeft');await check(0);
  assert.equal(await f.evaluate(el=>el.selectionStart),sample(0).length);
  await k.press('Escape');await check(-1);
  await p.evaluate(()=>__sections[1720].scrollIntoView({block:'center'}));
  await click(1720);await check(1720);
  const before=await p.evaluate(()=>__sections[1721].getBoundingClientRect().top);
  await click(1721);await check(1721);
  const after=await p.evaluate(()=>active.node.getBoundingClientRect().top);
  assert.ok(Math.abs(before-after)<=2,JSON.stringify({before,after}));
  await k.press('Escape');await check(-1);
  assert.deepEqual(await p.evaluate(()=>[dirty,serialized()]),[false,text]);
});

await test(async(p,k,f,q)=>{
  const source='开头文字 🌏\r\n\r\n第一行内容\r\n\r\n最后一段';
  await p.evaluate(text=>loadFile({name:'手势.md',text}),source);
  const xy=async i=>q('#paper p').first().evaluate((el,i)=>{
    const r=new Range();
    r.setStart(el.firstChild,i);r.setEnd(el.firstChild,i+1);
    const rect=r.getBoundingClientRect();
    return [rect.left+1,rect.top+rect.height/2];
  },i);
  const first=await xy(0),last=await xy(3);
  await p.mouse.move(...first);await p.mouse.down();
  await p.mouse.move(...last,{steps:6});await p.mouse.up();
  assert.ok(await p.evaluate(()=>!active&&!getSelection().isCollapsed));
  await p.evaluate(()=>getSelection().removeAllRanges());
  await p.mouse.click(...first);
  await f.evaluate(el=>el.setSelectionRange(0,2,'backward'));
  const client=browserType.name()==='chromium'?await p.context().newCDPSession(p):null;
  if(client)await client.send('Input.imeSetComposition',{text:'zhong',selectionStart:5,selectionEnd:5});
  else await f.dispatchEvent('compositionstart');
  await p.evaluate(()=>{blocks[1].node.querySelector('p').click();paper.click()});
  assert.deepEqual(await p.evaluate(()=>[active.block===blocks[0],composing,dirty]),[true,true,false]);
  if(client)await client.send('Input.insertText',{text:'中文'});
  else{
    await f.evaluate(el=>el.setRangeText('中文',0,2,'end'));
    await f.dispatchEvent('compositionend');
  }
  await q('#paper p').filter({hasText:'第一行'}).click();
  assert.equal(await q('#paper p').first().textContent(),'中文文字 🌏');
  await f.fill('**保留**');
  await q('#paper p').filter({hasText:'最后一段'}).click();
  assert.equal(await q('#paper strong').textContent(),'保留');
  assert.equal(await p.evaluate(()=>serialized()),source.replace('开头','中文').replace('第一行内容','**保留**'));
  await k.press('Control+z');await k.press('Control+z');
  assert.deepEqual(await p.evaluate(()=>[dirty,serialized()]),[false,source]);
});

await test(async(p,k,f,q)=>{
  const source='正文\n\n$$\nx^2\n$$\n\n再次点击\n\n| 标题 | 值 |\n| --- | --- |\n| 甲 | 乙 |';
  await p.evaluate(text=>loadFile({name:'特殊块.md',text}),source);
  await q('#paper p').first().click();
  await q('#paper math').click();
  assert.equal(await q('.equation-tools').count(),1);
  await k.press('Escape');
  await q('#paper p').last().click();
  await q('#paper td').last().click();
  assert.equal(await q('.grid-editor input:focus').inputValue(),'乙');
  await k.press('Escape');
  assert.deepEqual(await p.evaluate(()=>[dirty,serialized()]),[false,source]);
});
console.log('Unchanged paragraph focus retains neighbors, pointer and IME state, and respects math and table editors');
