import {test} from './browser.mjs';
import assert from 'node:assert/strict';
const sequence=[
  '~~~mermaid','sequenceDiagram','autonumber','actor U as 客户端','participant S as 服务端',
  'U->>+S: 查询记录','alt 已登录','S->>S: 读取缓存','else 未登录','Note over U,S: 密钥不写入日志',
  'end','S-->>-U: 返回结果','~~~'
].join('\n');
const legacy='~~~sequence\nTitle: Sample\nAlice->Bob: Request\nNote right of Bob: cached\nBob-->Alice: Reply\n~~~';
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'sequence.md',text}),sequence+'\n\n'+legacy);
  const svg=q('.diagram-sequence');
  assert.equal(await svg.count(),2);
  assert.equal(await svg.first().locator('.diagram-frame').count(),1);
  assert.equal(await svg.first().locator('.diagram-lifeline').count(),2);
  assert.equal(await svg.first().locator('.diagram-activation').count(),1);
  assert.equal(await svg.first().locator('.diagram-arrow').count(),3);
  assert.equal(await svg.last().locator('.diagram-arrow').count(),2);
  assert.match(await svg.first().textContent(),/3 · 返回结果/);
  const inside=await svg.evaluateAll(svgs=>svgs.every(svg=>{
    const bounds=svg.viewBox.baseVal;
    return [...svg.querySelectorAll('text')].every(text=>{
      const box=text.getBBox();
      return box.x>=0&&box.y>=0&&box.x+box.width<=bounds.width&&box.y+box.height<=bounds.height;
    });
  }));
  assert.ok(inside);
  await svg.first().locator('.diagram-node').first().click();
  await f.fill(sequence.replace('读取缓存','验证用户'));
  assert.ok((await svg.first().textContent()).includes('验证用户'));
  await k.press('Control+z');
  assert.equal(await f.inputValue(),sequence);
  await k.press('Escape');
  await q('#view').click();await q('#readonly-mode').click();
  await svg.first().click();
  assert.equal(await f.count(),0);
  assert.ok(await p.evaluate(()=>!dirty));
});
console.log('Mermaid and sequence messages, actors, notes, self calls, groups, editing and undo OK');
