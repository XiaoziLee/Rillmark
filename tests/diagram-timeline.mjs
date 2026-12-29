import assert from 'node:assert/strict';
import {checkChart} from './helpers/chart.mjs';
for(const direction of ['',' TD']){
  const source=[
    'timeline'+direction,'title 文稿校对','section 采集','09:00 : 访谈 : 录音',
    '      : 逐句转写并再次核对资料中的单位与数量','11:00 : 拍照',
    'section 编辑','第二天 : 整理<br>照片','下一周 : 定稿'
  ].join('\n');
  await checkChart('timeline',{
    source,invalid:source.replace('第二天',''),message:/第 8 行.*时间段/,
    corrected:source.replace('定稿','<image href="https://example.org/">'),needle:'<image'
  },async chart=>{
    const positions=await chart.evaluate((svg,down)=>{
      const boxes=kind=>[...svg.querySelectorAll('.timeline-'+kind+' rect')].map(el=>{
        const {x,y,width,height}=el.getBBox();
        return {span:down?height:width,t:down?y+height/2:x+width/2,e:down?x+width/2:y+height/2,
          fill:el.getAttribute('fill')};
      });
      return [boxes('section'),boxes('period'),boxes('event')];
    },Boolean(direction));
    const [sections,ps,events]=positions;
    assert.deepEqual(positions.map(row=>row.length),[2,4,6]);
    assert.deepEqual(await chart.locator('.timeline-period text').allTextContents(),['09:00','11:00','第二天','下一周']);
    assert.equal(await chart.locator('.timeline-mark').count(),4);
    for(const [i,p] of ps.entries()){
      if(i)assert.ok(ps[i-1].t<p.t);
      const section=sections[Math.floor(i/2)];
      assert.equal(section.fill,p.fill);
      assert.ok(Math.abs(section.t-p.t)<section.span/2);
    }
    assert.notEqual(ps[1].fill,ps[2].fill);
    assert.ok(events[0].e<events[1].e&&events[1].e<events[2].e);
    assert.deepEqual(events.map(event=>event.t),[0,0,0,1,2,3].map(i=>ps[i].t));
  });
}
console.log('Timeline period order, section geometry, continuation events, both directions and safe editing OK');
