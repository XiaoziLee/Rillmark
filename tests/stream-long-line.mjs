import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const prefix='x'.repeat(4096)+'# **连续文字** '.padEnd(4096,'a')+
    '- [ ] 假任务 '.padEnd(4096,'b')+'~~~js '.padEnd(4096,'c')+
    'x'.repeat(4094)+'👨🏽‍💻'+'正文'.repeat(70)+'\r\n\r\n# 真标题\r\n';
  await p.evaluate(text=>webOpen(new File([text,'一'.repeat(800000)],'超长行.md')),prefix);
  const jump=offset=>p.evaluate(offset=>flow.jump({page:0,offset},undefined,false),offset);
  await jump(4100);
  assert.equal(await q('#paper h1').count(),0);
  assert.equal(await q('#paper strong').first().innerText(),'连续文字');
  assert.equal(await q('#paper .continued-line p').first().evaluate(el=>el.textContent.includes('\u2060')),false);
  assert.equal(await q('#paper .continued-line>.block').first().evaluate(el=>getComputedStyle(el).marginBottom),'0px');
  await jump(8196);
  assert.equal(await q('#paper input[type=checkbox]').count(),0);
  await jump(12294);
  assert.equal(await q('#paper pre').count(),0);
  const at=prefix.indexOf('👨');
  await jump(at+1);
  assert.equal(await q('#paper p').filter({hasText:'👨🏽‍💻'}).count(),1);
  await p.evaluate(at=>flow.jump({page:0,offset:at}),at);
  assert.ok((await f.inputValue()).startsWith('👨🏽‍💻'));
  await k.press('Delete');
  assert.ok(!(await p.evaluate(()=>state.text.includes('👨')||state.text.includes('🏽')||state.text.includes('💻'))));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&state.text.includes('👨🏽‍💻'));
  await jump(at+150);
  assert.equal(await q('#paper h1').first().textContent(),'真标题');
  assert.ok(await p.evaluate(()=>flow.store.pieces.length<=3&&paper.querySelectorAll('.flow-run').length<12));
});
