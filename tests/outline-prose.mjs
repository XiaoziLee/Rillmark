import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(12000);
  const source='# 前言\r\n\r\n普通段落\n\n## 重名\n\n'+('正文 **重点**\n\n'.repeat(1100))+'## 重名\r\n';
  await p.evaluate(text=>{
    loadFile({name:'固定大纲.md',text});
    window.finalHeading=blocks.at(-1).node;
    window.calls=0;
    const invoke=call;
    call=args=>{
      if(args.op==='render'&&args.text===state.text)calls++;
      return invoke(args);
    };
  },source);
  const titles=q('.outline-title');
  const settled=()=>p.waitForFunction(()=>document.querySelector('.outline-list')?.inert===false);
  await q('#outline').click();
  await q('#outline-pin').click();
  assert.deepEqual(await titles.allTextContents(),['前言','重名','重名']);
  await p.evaluate(()=>{window.row=document.querySelector('.outline-row:last-child').entry.row});
  await q('#paper p').first().click();
  for(const line of ['中文👩‍💻 标记','改','第二次输入 **加粗**']){
    await f.fill(line);
    await settled();
    assert.deepEqual(await p.evaluate(()=>[calls,row===document.querySelector('.outline-row:last-child').entry.row,
      row.offset===state.text.lastIndexOf('## 重名'),document.activeElement===active.field]),
      [0,true,true,true]);
  }
  await q('#outline-panel input').fill('重名');
  await titles.last().click();
  assert.deepEqual(await p.evaluate(()=>[calls,document.activeElement===finalHeading,
    state.caret===state.text.lastIndexOf('## 重名'),serialized()]),
    [0,true,true,source.replace('普通段落','第二次输入 **加粗**')]);

  // Published rows from a temporary heading must not survive the next prose edit.
  await q('#outline-panel input').fill('');
  await q('#paper p').first().click();
  await f.fill('## 临时标题');
  await settled();
  assert.deepEqual(await titles.allTextContents(),['前言','临时标题','重名','重名']);
  await f.fill('正文\n\n### 插入标题');
  await settled();
  assert.deepEqual(await titles.allTextContents(),['前言','插入标题','重名','重名']);
  await f.fill('正文恢复');
  await settled();
  assert.deepEqual(await titles.allTextContents(),['前言','重名','重名']);
  await k.press('Control+z');
  await settled();
  assert.deepEqual(await titles.allTextContents(),['前言','插入标题','重名','重名']);
  await k.press('Control+y');
  await settled();
  assert.deepEqual(await titles.allTextContents(),['前言','重名','重名']);
  await titles.last().click();
  assert.equal(await p.evaluate(()=>state.caret===state.text.lastIndexOf('## 重名')),true);
});
console.log('Pinned outline follows shifted offsets without reparsing prose and discards temporary headings');
