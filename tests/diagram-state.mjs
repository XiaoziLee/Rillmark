import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=[
  '~~~mermaid','stateDiagram-v2','direction LR',
  'state "等待" as ready','state "运行" as active',
  '[*] --> ready','ready --> active: 启动','active --> ready: 取消',
  'active --> [*]: 完成','~~~'
].join('\n');
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'states.md',text}),source);
  const svg=q('.diagram-state');
  assert.equal(await svg.locator('.state-initial circle').count(),1);
  assert.equal(await svg.locator('.state-final circle').count(),2);
  assert.equal(await svg.locator('.diagram-arrow').count(),4);
  assert.deepEqual(await svg.locator('.diagram-caption text').allTextContents(),['启动','取消','完成']);
  assert.deepEqual(await svg.locator('.process text').allTextContents(),['等待','运行']);
  const layout=await svg.evaluate(node=>{
    const start=node.querySelector('.state-initial').getBBox();
    const end=node.querySelector('.state-final').getBBox();
    const boxes=[...node.querySelectorAll('.diagram-node,.diagram-caption')].map(n=>n.getBBox());
    return {forward:start.x+start.width<end.x,
      overlap:boxes.some((a,i)=>boxes.slice(i+1).some(b=>a.x<b.x+b.width&&b.x<a.x+a.width&&
        a.y<b.y+b.height&&b.y<a.y+a.height))};
  });
  assert.deepEqual(layout,{forward:true,overlap:false});
  if(process.env.RILLMARK_DIAGRAM_SHOTS)await svg.screenshot({path:'test-results/state.png'});
  await svg.locator('.state-initial circle').click();
  assert.equal(await f.inputValue(),source);
  await f.fill(source.replace('ready --> active: 启动','ready -->'));
  assert.match(await q('.diagram-error').textContent(),/第 6 行/);
  const fixed=source.replace('运行','处理中');
  await f.fill(fixed);
  assert.match(await svg.textContent(),/处理中/);
  await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),fixed);
  const file=p.waitForEvent('download');
  await q('.diagram-export').selectOption('svg');
  const xml=await readFile(await (await file).path(),'utf8');
  assert.match(xml,/处理中/);
  assert.doesNotMatch(xml,/<script|<foreignObject|href=/);
});
console.log('State start, end, aliases, labelled cycles, editing and export OK');
