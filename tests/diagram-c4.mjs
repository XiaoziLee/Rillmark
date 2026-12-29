import assert from 'node:assert/strict';
import {checkChart} from './helpers/chart.mjs';
const source=[
  'C4Container','title 离线写作工具','Person(writer, "作者")',
  'System_Boundary(app, "桌面应用") {',
  'Container(view, "编辑区", "WebView", "打开后立即处理输入, 同时显示长文档中的可见内容")',
  'ContainerDb(cache, "本地索引", "SQLite")','}',
  'Rel(writer, view, "输入")','BiRel(view, cache, "读写", "SQL")'
].join('\n');
await checkChart('c4',{
  source,invalid:source.replace('BiRel(view, cache','BiRel(view, other'),message:/第 9 行.*标识符/,
  corrected:source.replace('本地索引',"<image href='https://example.org/'>"),needle:'<image'
},async chart=>{
  assert.equal(await chart.locator('.c4-node').count(),3);
  assert.equal(await chart.locator('.diagram-edge').count(),2);
  assert.equal(await chart.locator('.diagram-arrow').count(),3);
  assert.equal(await chart.locator('.diagram-group-title').textContent(),'桌面应用');
  assert.match(await chart.locator('.c4-node').nth(2).textContent(),/ContainerDb: SQLite/);
  assert.deepEqual(await chart.evaluate(svg=>{
    const b=svg.querySelector('.diagram-group rect').getBBox();
    return [...svg.querySelectorAll('.c4-node rect')].map(node=>{
      const a=node.getBBox();
      return a.x>b.x&&a.y>b.y&&a.x+a.width<b.x+b.width&&a.y+a.height<b.y+b.height;
    });
  }),[false,true,true]);
});
console.log('C4 aliases, app boundary membership, system roles, technology and bidirectional relationships OK');
