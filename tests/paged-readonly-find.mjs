import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const line='开头 **段内甲目标** ，正文 附近乙目标';
  const prefix=line+'\r\n\r\n';
  const middle='| 列一 | 列二 |\n|---|---|\r\n| 普通 | 丙目标 |\n\n';
  await p.evaluate(async data=>{
    await webOpen(new File([data,'后续文稿\n\n'.repeat(200000)],'只读.md'));
  },prefix+middle);
  await q('#view').click();
  await q('#readonly-mode').click();
  await k.press('Control+f');
  const query=q('#page-search input[type=search]'),preview=q('#page-search .match-source');
  await query.fill('目标');
  const plain=(prefix+middle).replace(/\r\n/g,'\n');
  async function find(expected,reverse=false,wrapped=false){
    await query.press(reverse?'Shift+Enter':'Enter');
    await p.waitForFunction(()=>document.querySelector('#page-search output')?.textContent.includes('找到'));
    assert.equal((await q('#page-search output').textContent()).includes('循环'),wrapped);
    assert.equal(await p.evaluate(()=>state.caret),expected);
    assert.equal(await preview.locator('mark').textContent(),await query.inputValue());
    assert.ok(await p.evaluate(()=>state.readOnly&&!state.raw&&!active&&!dirty&&!pageEdits.size));
    assert.equal(await q('#paper textarea,.grid-editor').count(),0);
    assert.ok(await q('#page-search input[type=text]').isHidden());
  }
  const first=plain.indexOf('目标'),second=plain.indexOf('目标',first+1);
  await find(first);
  assert.equal(await q('#paper strong').first().textContent(),'段内甲目标');
  assert.ok(await p.evaluate(()=>!globalThis.CSS?.highlights||!globalThis.Highlight||
    [...CSS.highlights.get('page-match')??[]].some(r=>r.toString()==='目标')));
  await find(second);
  await find(plain.lastIndexOf('目标'));
  await find(first,false,true);
  await find(plain.lastIndexOf('目标'),true,true);
  await query.fill('**');
  await find(plain.indexOf('**'),false,true);
  assert.equal(await preview.locator('mark').textContent(),'**');
  await k.press('Escape');
  assert.equal(await preview.count(),0);
  assert.ok(await p.evaluate(()=>!CSS.highlights?.has('page-match')&&state.readOnly&&!active&&!dirty));

  // A result split across a 64 KiB seam includes literal angle brackets
  // and an astral character. No markup from a source preview is executed.
  const token='<i>🌏标记</i>';
  const prefix2='a'.repeat(65536-4);
  await p.evaluate(async({prefix2,token})=>{
    await webOpen(new File([prefix2,token,'\n\n','尾段\n\n'.repeat(300000)],'边界.md'));
  },{prefix2,token});
  if(!await p.evaluate(()=>state.readOnly)){
    await q('#view').click();await q('#readonly-mode').click();
  }
  await k.press('Control+f');await query.fill(token);
  await find(prefix2.length);
  assert.equal(await preview.locator('i').count(),0);
  assert.ok((await preview.textContent()).length<150);
  await q('#page-regex').click();
  await query.fill('^');
  await query.press('Enter');
  await preview.locator('mark:empty').waitFor({state:'attached'});
  const firstLine=await p.evaluate(()=>state.caret);
  await query.press('Enter');
  await p.waitForFunction(old=>state.caret!==old,firstLine);
  assert.ok(await p.evaluate(()=>state.readOnly&&!active&&!dirty&&!pageEdits.size));
});
