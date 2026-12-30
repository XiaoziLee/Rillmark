import {radicalInk} from './radical-ink.mjs';
import {crampedExponentRise} from './radical-exponents.mjs';
import {fractionMetrics} from './fraction-metrics.mjs';
import assert from 'node:assert/strict';

export async function checkSurds(p,q,rows,label){
  await fractionMetrics(p,q,rows,true);
  const ink=await radicalInk(q,label,420);
  assert.equal(ink.length,rows.length);
  for(const [i,paint] of ink.entries()){
    const {top,low,bar,num,den,axis}=paint;
    const [tex,,height,depth]=rows[i],why=JSON.stringify({tex,paint});
    const [above,below]=tex.split('}{');
    assert.ok(Math.abs(axis-2.5)<.1&&bar[0]<bar[1],why);
    assert.ok(num[0]<num[1]&&num[1]+1<bar[0]&&bar[1]+1<den[0]&&den[0]<den[1],why);
    if(above.includes('\\sqrt'))assert.ok(top[0]!=null&&top[1]+1<num[0],why);
    if(below.includes('\\sqrt'))assert.ok(low[0]>bar[1]+1&&low[1]+1<den[0],why);
    // At 60px, the ink bounds can round by one pixel at each edge.
    // The tall sign has one 0.4pt rule of whitespace above the bar.
    if(height>12)assert.ok(Math.abs(paint.above+.4-height)<2/6,why);
    if(depth>7)assert.ok(Math.abs(paint.below-depth)<2/6,why);
  }
  await crampedExponentRise(q,'#paper .rm-script-root msup',rows);
}
