import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const command=()=>q('#headings').selectOption('frontmatter');
  const body='\ufeff# 题目\r\n\r\n文本🌏\r\n第二行\n\n尾';
  await p.evaluate(text=>loadFile({name:'稿.md',text}),body);
  await q('#paper p').first().click();
  await f.evaluate(el=>el.setSelectionRange(0,4,'backward'));
  await command();
  assert.equal(await f.inputValue(),'---\ntitle: \n---');
  await k.insertText('第一稿');await k.press('Escape');
  const actual=body.replace('\ufeff','\ufeff---\r\ntitle: 第一稿\r\n---\r\n\r\n');
  assert.equal(await p.evaluate(()=>serialized()),actual);
  await q('#paper p').last().click();await command();
  assert.equal(await f.evaluate(el=>el.selectionStart),11);
  assert.equal(await p.evaluate(()=>serialized()),actual);
  await k.press('Control+z');await k.press('Control+z');
  assert.equal(await p.evaluate(()=>serialized()),body);
  assert.deepEqual(await f.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]),[0,4,'backward']);
  await q('#source').click();await p.evaluate(()=>executeEditorCommand('frontmatter'));
  assert.equal(await f.evaluate(el=>el.selectionStart),11);
  assert.equal(await p.evaluate(()=>state.text.match(/title:/g)?.length),1);
  await q('#source').click();await k.press('Escape');
  await q('#view').click();await q('#readonly-mode').click();
  assert(await q('#headings').isDisabled());await p.evaluate(()=>executeEditorCommand('frontmatter'));assert.equal(await f.count(),0);
});
await test(async(p,k,f,q)=>{
  await p.evaluate(async()=>{
    await webOpen(new File(['\ufeff# 原文\r\n\r\n','abcd\r\n\r\n'.repeat(450000)],'长稿.md'));
    await flow.jump({page:32,offset:41});
  });
  const start=await p.evaluate(()=>flow.cursor());
  assert.equal(start.page,32);
  await q('#headings').selectOption('frontmatter');
  await p.waitForFunction(()=>active?.field?.value.includes('title: '));
  assert.deepEqual(await p.evaluate(()=>Array.from(pageEdits.keys())),[0]);
  assert.match(await p.evaluate(()=>pageEdits.get(0).text.slice(0,50)),/^\ufeff---\r\ntitle: \r\n---\r\n\r\n# 原文\r\n/);
  await k.press('Control+z');
  await p.waitForFunction(()=>!pageEdits.size&&active?.field&&flow.cursor().page===32);
  assert.deepEqual(await p.evaluate(()=>flow.cursor()),start);
  await k.press('Control+y');await p.waitForFunction(()=>!!active?.field?.value.includes('title: '));
  assert.equal(await p.evaluate(()=>flow.cursor().offset),11);
});
console.log('Create and revisit YAML, mixed original endings, backward selection and long-distance undo/redo');
