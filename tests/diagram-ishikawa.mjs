import assert from 'node:assert/strict';
import {checkChart} from './helpers/chart.mjs';
const source=[
  'ishikawa-beta','文稿交付延迟','  准备','    资料不完整','      引用缺页码','      没有原文',
  '    关键术语没有和上一章的文字保持统一','  复核','    排版','      公式基线',
  '  设备','    电池耗尽','  时间','    日程冲突'
].join('\n');
await checkChart('ishikawa',{
  source,invalid:source+'\n另一件事',message:/第 15 行.*缩进/,
  corrected:source.replace('日程冲突',"<image href='https://example.org/'>"),needle:'<image'
},async chart=>{
  assert.equal(await chart.locator('.fish-rib').count(),4);
  assert.equal(await chart.locator('.fish-cause').count(),5);
  assert.equal(await chart.locator('.fish-factor').count(),3);
  assert.equal(await chart.locator('.fish-effect').textContent(),'文稿交付延迟');
  const issues=await chart.evaluate(svg=>{
    const errors=[];
    const spine=svg.querySelector('.fish-spine');
    const mid=spine.getPointAtLength(0).y;
    const start=path=>path.getPointAtLength(0);
    const end=path=>path.getPointAtLength(path.getTotalLength());
    for(const [i,rib] of Array.from(svg.querySelectorAll('.fish-rib')).entries()){
      const bone=rib.querySelector('.fish-bone'),a=start(bone),b=end(bone);
      if(Math.abs(b.y-mid)>0.1||(i%2===0?a.y>=mid:a.y<=mid))errors.push('spine');
      for(const stem of rib.querySelectorAll('.fish-stem')){
        const t=end(stem),left=start(stem);
        const x=a.x+(b.x-a.x)*(t.y-a.y)/(b.y-a.y);
        if(Math.abs(t.x-x)>.01||t.x<=left.x)errors.push('rib');
        for(const part of stem.parentElement.querySelectorAll('.fish-factor path')){
          const p=end(part);
          if(!(left.x<p.x&&p.x<t.x&&Math.abs(p.y-t.y)<.01))errors.push('factor');
        }
      }
    }
    return errors;
  });
  assert.deepEqual(issues,[]);
});
console.log('Ishikawa problem spine, alternating categories, nested causal connections and correction OK');
