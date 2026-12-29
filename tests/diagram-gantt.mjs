import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=['~~~mermaid','gantt','title 产品发布计划','dateFormat YYYY-MM-DD',
  'axisFormat %m月%d日','excludes weekends','section 设计','确认范围 :done, scope, 2026-01-02, 2d',
  '交互原型 :active, mock, 2026-01-05, 2d','section 交付','功能开发 :crit, build, after scope mock, 3d',
  '回归测试 :after build, 1d','正式发布 :milestone, ship, after build, 0d','~~~'].join('\n');
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'甘特图.md',text}),source);
  const svg=q('.diagram-gantt');
  assert.equal(await svg.count(),1);
  assert.equal(await svg.locator('.gantt-bar').count(),4);
  assert.equal(await svg.locator('.gantt-section').count(),2);
  assert.equal(await svg.locator('.gantt-milestone').count(),1);
  assert.equal(await svg.locator('.gantt-weekend').count(),4);
  const dates=await svg.locator('.gantt-task title').allTextContents();
  assert.match(dates[0],/2026-01-02 → 2026-01-06/);
  assert.match(dates[2],/2026-01-07 → 2026-01-10/);
  assert.match(dates[3],/2026-01-12 → 2026-01-13/);
  const timing=await svg.evaluate(el=>{
    const boxes=[...el.querySelectorAll('.gantt-bar')].map(bar=>bar.getBBox());
    const ticks=[...el.querySelectorAll('.gantt-tick')].map(node=>node.getBBox());
    const width=el.viewBox.baseVal.width;
    return {dependency:boxes[1].x+boxes[1].width===boxes[2].x,
      labels:ticks.every((box,i)=>box.x>=0&&box.x+box.width<=width&&(!i||ticks[i-1].x+ticks[i-1].width<box.x))};
  });
  assert.deepEqual(timing,{dependency:true,labels:true});
  if(process.env.RILLMARK_DIAGRAM_SHOTS)await svg.screenshot({path:'test-results/gantt.png'});
  const download=p.waitForEvent('download');
  await q('.diagram-export').selectOption('svg');
  const xml=await readFile(await (await download).path(),'utf8');
  assert.match(xml,/正式发布/);
  assert.doesNotMatch(xml,/href=|<script|<image|<foreignObject/);
  await svg.locator('.gantt-bar').first().click();
  await f.fill(source.replace('after scope mock','after missing'));
  assert.match(await q('.diagram-error').textContent(),/依赖/);
  await f.fill(source.replace('功能开发','离线开发'));
  assert.match(await svg.textContent(),/离线开发/);
});
console.log('Gantt civil dates, weekend exclusions, dependency geometry, SVG export and editing OK');
