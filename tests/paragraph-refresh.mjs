import assert from 'node:assert/strict';
import {browserType,test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  const lines=Array.from({length:2400},(_,i)=>'段落'+i+' **强调** 远处文字🌏');
  lines[0]='# 第一章';lines[4]='[跳到末章](#末章)';lines[2399]='## 末章';
  const source=rows=>'\ufeff'+rows.map((line,i)=>line+(i%2?'\r\n\r\n':'\n\n')).join('');
  const original=source(lines);
  await p.evaluate(text=>{
    loadFile({name:'大段落.md',text});
    window.samples=blocks.map(b=>b.node);
    const actual=call;
    window.complete=0;
    call=args=>{
      if(args.op==='render'&&args.text===state.text)complete++;
      return actual(args);
    };
    window.sameBlocks=()=>renderDocument().every(({start,end,kind,html},i)=>{
      const b=blocks[i];
      return b?.start===start&&b.end===end&&b.kind===kind&&b.html===html;
    });
  },original);
  const click=i=>q('#paper > section').nth(i).locator('p').click({position:{x:8,y:8}});
  const check=async (index,ignore)=>{
    const view=await p.evaluate(ignore=>[
      state.dense,window.complete,blocks.indexOf(active?.block),
      samples.filter((node,i)=>!ignore.includes(i)&&(!node.isConnected||blocks[i]?.node!==node)).length,
      active?.field===document.activeElement,
    ],ignore);
    assert.deepEqual(view,[false,0,index,0,index>=0]);
    assert.equal(await p.evaluate(()=>serialized()),source(lines));
  };
  await click(1);
  await f.evaluate(el=>el.setSelectionRange(el.value.length,el.value.length));
  await k.insertText(' 增补👩‍🚀');
  lines[1]+=' 增补👩‍🚀';
  await k.press('ArrowRight');
  await check(2,[1,2]);
  assert.deepEqual(await f.evaluate(el=>[el.value,el.selectionStart]),[lines[2],0]);
  lines[2]='**缩短**';
  await f.fill(lines[2]);
  const y=await q('#paper > section').nth(3).evaluate(el=>el.getBoundingClientRect().top);
  await click(3);
  await check(3,[1,2,3]);
  assert.ok(Math.abs(await f.evaluate(el=>el.closest('section').getBoundingClientRect().top)-y)<=2);
  assert.equal(await q('#paper > section').nth(2).locator('strong').textContent(),'缩短');
  lines[3]='编辑后按 Esc';
  await f.fill(lines[3]);
  await k.press('Escape');
  await check(-1,[1,2,3]);
  assert.equal(await p.evaluate(()=>sameBlocks()),true);
  const link=q('#paper a[data-heading]');
  await link.click();
  assert.equal(await p.evaluate(()=>state.caret===state.text.indexOf('## 末章')),true);
  await q('#heading-return').click();
  assert.ok(await link.evaluate(el=>el===document.activeElement));
  for(let n=0;n<3;n++)await k.press('Control+z');
  assert.deepEqual(await p.evaluate(()=>[dirty,serialized()]),[false,original]);
  for(let n=0;n<3;n++)await k.press('Control+y');
  assert.deepEqual(await p.evaluate(()=>[dirty,serialized()]),[true,source(lines)]);
});

await test(async(p,k,f,q)=>{
  const raw='首段\r\n\r\n中段\n\n末段\r';
  await p.evaluate(text=>{
    loadFile({name:'输入.md',text});
    window.last=blocks.at(-1).node;
  },raw);
  await q('#paper p').first().click();
  await f.evaluate(el=>el.setSelectionRange(0,2,'backward'));
  const ime=browserType.name()==='chromium'?await p.context().newCDPSession(p):null;
  if(ime)await ime.send('Input.imeSetComposition',{text:'zhong',selectionStart:5,selectionEnd:5});
  else await f.dispatchEvent('compositionstart');
  await p.evaluate(()=>blocks[1].node.querySelector('p').click());
  assert.deepEqual(await p.evaluate(()=>[composing,dirty,serialized()]),[true,false,raw]);
  if(ime)await ime.send('Input.insertText',{text:'中文 e\u0301'});
  else{
    await f.evaluate(el=>el.setRangeText('中文 e\u0301',0,2,'end'));
    await f.dispatchEvent('compositionend');
  }
  await k.press('ArrowDown');
  assert.deepEqual(await p.evaluate(()=>[last.isConnected,active.block===blocks[1],serialized()]),
    [true,true,raw.replace('首段','中文 e\u0301')]);
  await k.press('Control+z');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty,...selection()]),[raw,false,0,2]);
});

await test(async(p,k,f,q)=>{
  const raw='前言\n\n正文\n\n第二章';
  const edits=['# 新标题','新段\n\n更多文字','$$\nx^2\n$$','[链接](#后记)','<kbd>提示</kbd>','', '    缩进'];
  for(const value of edits){
    await p.evaluate(text=>loadFile({name:'结构.md',text}),raw);
    await q('#paper p').nth(1).click();
    await f.fill(value);
    await k.press('Escape');
    assert.deepEqual(await p.evaluate(()=>blocks.map(({start,end,kind,html})=>({start,end,kind,html}))),
      await p.evaluate(()=>renderDocument()));
    assert.equal(await p.evaluate(()=>serialized()),raw.replace('正文',()=>value));
    assert.equal(await q('#paper h1').count(),value.startsWith('# ')?1:0);
    await k.press('Control+z');
    await k.press('Escape');
    assert.equal(await q('#paper h1').count(),0);
    assert.equal(await p.evaluate(()=>serialized()),raw);
  }
});
await test(async(p,k,f,q)=>{
  await p.evaluate(()=>loadFile({name:'大纲.md',text:'[toc]\n\n首段\n\n## 末章\n\n末段'}));
  const titles=q('#paper .doc-toc button');
  await q('#paper p').first().click();
  await f.fill('# 临时标题');
  assert.deepEqual(await titles.allTextContents(),['临时标题','末章']);
  await f.fill('还原为普通文字');
  await k.press('Escape');
  assert.deepEqual(await titles.allTextContents(),['末章']);
  await titles.click();
  assert.equal(await p.evaluate(()=>state.caret===state.text.indexOf('## 末章')),true);
  // Crossing either ordinary/dense cutover must still run the normal planner.
  const long=('文'.repeat(998)+'\n\n').repeat(179)+'文'.repeat(994);
  const gaps='文\n\n\n'.repeat(1300)+('文'.repeat(998)+'\n\n').repeat(14)+'文'.repeat(794);
  for(const source of ['首段\n\n'+long,'首段\n\n'+gaps]){
    await p.evaluate(text=>loadFile({name:'临界.md',text}),source);
    assert.equal(await p.evaluate(()=>state.dense),false);
    await q('#paper p').first().click();
    await f.fill('加长这一段');
    await k.press('Escape');
    assert.equal(await p.evaluate(()=>state.dense),true);
    assert.equal(await p.evaluate(()=>state.text),source.replace('首段','加长这一段'));
  }
});
console.log('Independent prose refresh keeps distant nodes, caret, IME and heading anchors, with full layout on structural edits');
