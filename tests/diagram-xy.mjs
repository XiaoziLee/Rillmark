import assert from 'node:assert/strict';
import {checkChart} from './helpers/chart.mjs';
for(const orientation of ['xychart-beta','xychart horizontal']){
  const source=[
    orientation,'title "观测与预测"','x-axis "地区" ["第一组, 东区", 第二组, "地势较高的西部山区长期观测站", 第四组]',
    'y-axis "温度变化（摄氏度）" -20 --> 30','bar "实测" [10, -20, 0, 30]','line "模型" [10, -20, 0, 30]'
  ].join('\n');
  await checkChart('xy',{
    source, invalid:source.replace('-20, 0','-21, 0'),message:/第 5 行.*范围/,
    corrected:source.replace('"观测与预测"',"<image href='https://example.org/'>").replace('10, -20','12.5, -20'),
    needle:'<image'
  },async chart=>{
    assert.deepEqual(await chart.locator('.xy-key text').allTextContents(),['实测','模型']);
    assert.deepEqual(await chart.locator('.xy-tick text').allTextContents(),['-20','-10','0','10','20','30']);
    assert.equal(await chart.locator('.xy-category').count(),4);
    assert.ok((await chart.locator('.xy-category').nth(2).textContent()).includes('长期观测站'));
    const geometry=await chart.evaluate((svg,horizontal)=>{
      const base=svg.querySelector('.xy-baseline').getPointAtLength(0);
      const bars=[...svg.querySelectorAll('.xy-bar')].map(b=>b.getBBox());
      const line=[...svg.querySelectorAll('.xy-line circle')];
      const zero=horizontal?base.x:base.y;
      return line.map((dot,i)=>{
        const {x,y,width,height}=bars[i],cx=+dot.getAttribute('cx'),cy=+dot.getAttribute('cy');
        const center=horizontal?y+height/2-cy:x+width/2-cx;
        const a=horizontal?x:y,b=a+(horizontal?width:height);
        const value=horizontal?cx:cy;
        return {center,offset:horizontal?value-zero:zero-value,
          error:Math.max(Math.abs(Math.min(value,zero)-a),Math.abs(Math.max(value,zero)-b))};
      });
    },orientation.includes('horizontal'));
    assert.equal(geometry.length,4);
    for(const [i,{center,offset,error}] of geometry.entries()){
      assert.ok(Math.abs(center)<0.01&&error<0.01);
      assert.ok(Math.abs(offset-geometry[0].offset*[1,-2,0,3][i])<0.01);
    }
    assert.ok(geometry[0].offset>0);
  });
}
console.log('XY categorical labels, signed bars, line coordinates, horizontal axes, safe edits and SVG export OK');
