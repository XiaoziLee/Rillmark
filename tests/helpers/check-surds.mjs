import {radicalInk} from './radical-ink.mjs';
import {crampedExponentRise} from './radical-exponents.mjs';
import {mixedMath} from './mixed-math.mjs';
import assert from 'node:assert/strict';

export async function checkSurds(p,q,rows,label){
  const peak=[0,0,0],failures=new Map();
  await mixedMath(p,q,rows,(actual,ref,why)=>{
    // The surrounding lines absorb the additional height and depth
    // only when the formula exceeds the normal line box.
    const before=Math.max(0,ref.above-11.8)*actual.unit;
    const after=Math.max(0,ref.below-4.7)*actual.unit;
    assert.ok(Math.abs(actual.before-actual.line-before)<1,why);
    assert.ok(Math.abs(actual.after-actual.line-after)<1,why);
    for(const [i,key] of ['width','above','below'].entries()){
      const diff=Math.abs(actual[key]-ref[key]);
      peak[i]=Math.max(peak[i],diff);
      // Gecko's fraction rule is at least one CSS pixel. Below 25px
      // math size, each side can gain half of the extra thickness.
      const extra=i&&actual[key]>ref[key]&&process.env.RILLMARK_ENGINE==='firefox'?
        Math.max(0,1/actual.unit-.4)/2:0;
      if(diff>.04+extra)failures.set(ref.tex,[key,actual[key],ref[key]]);
    }
  },':scope > mfrac');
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
  if(process.env.RILLMARK_MATH_METRICS)console.log('Maximum errors in pt',peak,'failed formulas',failures.size);
  assert.equal(failures.size,0,JSON.stringify([...failures]));
}
