import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await k.type('---');await k.press('Enter');
  const empty='---\n\n---';
  assert.equal(await f.inputValue(),empty);
  assert.equal(await f.evaluate(el=>el.selectionStart),4);
  await k.press('Control+z');assert.equal(await f.inputValue(),'---');
  await f.evaluate(el=>el.setSelectionRange(3,3));await k.press('Enter');
  assert.equal(await p.evaluate(()=>state.text),empty);
  await f.evaluate(el=>el.setSelectionRange(4,4));
  const yaml=['Author: 甲','extra:','  - 一','  - 二','custom: |','  原样保留','  第 2 行'];
  for(const [i,line] of yaml.entries()){
    if(i)await k.press('Enter');
    await k.insertText(line);
  }
  await k.press('Control+Enter');
  await k.insertText('正文');
  await k.press('Enter');await k.type('---');await k.press('Enter');
  await k.insertText('结尾');
  await k.press('Escape');
  const expected='---\n'+yaml.join('\n')+'\n---\n\n正文\n\n---\n\n结尾';
  assert.equal(await p.evaluate(()=>state.text),expected);
  assert.equal(await q('#paper .metadata').count(),1);
  assert.equal(await q('#paper hr').count(),1);
  const saved=p.waitForEvent('download');await q('#save').click();
  const buffer=await readFile(await (await saved).path());
  assert.equal(buffer.toString(),expected);
  const pick=p.waitForEvent('filechooser');await q('#open').click();
  await (await pick).setFiles({name:'文首.md',mimeType:'text/markdown',buffer});
  await p.getByRole('button',{name:'放弃更改'}).click();
  await p.waitForFunction(()=>state.name==='文首.md');
  assert.equal(await p.evaluate(()=>state.text),expected);
  assert.equal(await q('#paper .metadata').count(),1);
});
