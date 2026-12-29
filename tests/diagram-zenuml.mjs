import assert from 'node:assert/strict';
import {checkChart} from './helpers/chart.mjs';
const source=[
  'zenuml','title 打开文稿','@Actor Client as 作者','Service as 编辑器','@Database Storage as 本地文稿',
  'Client->Service.open(文稿) {','  // 只读取首屏所需的文稿片段',
  '  Storage.read(从段落开头至当前视口末尾的文字) {','    return 正文','  }',
  '  if(准备就绪) {','    Service->Client: 提示','  } else {','    Service->Client: 稍候','  }',
  '  return 完成','}'
].join('\n');
await checkChart('zenuml',{
  source,invalid:source.slice(0,-2),message:/闭合/,
  corrected:source.replace('稍候',"<image href='https://example.org/'>"),needle:'<image'
},async chart=>{
  for(const [sel,n] of [['.zen-actor',1],['.zen-database',1],['.diagram-frame',1],
    ['.diagram-activation',2],['.diagram-lifeline',3],['.zen-async',2]]){
    assert.equal(await chart.locator(sel).count(),n,sel);
  }
  const links=await chart.evaluate(svg=>{
    const actors=[...svg.querySelectorAll('.diagram-lifeline')].map(line=>line.getBBox().x);
    const near=x=>actors.findIndex(at=>Math.abs(at-x)<15);
    return Array.from(svg.querySelectorAll('path.diagram-edge:not(.zen-async)'))
      .filter(path=>path.getAttribute('stroke-dasharray')!=='4 4').map(path=>{
        const start=path.getPointAtLength(0),end=path.getPointAtLength(path.getTotalLength());
        return [near(start.x),near(end.x),path.getAttribute('stroke-dasharray')==='6 4'];
      });
  });
  assert.deepEqual(links,[[0,1,false],[1,2,false],[2,1,true],[1,0,false],[1,0,false],[1,0,true]]);
  assert.match(await chart.textContent(),/从段落开头至当前视口末尾的文字/);
});
console.log('ZenUML caller stack, nested replies, alternate branches, actor roles, syntax recovery and isolation OK');
