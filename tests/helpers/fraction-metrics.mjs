import {mixedMath} from './mixed-math.mjs';
import assert from 'node:assert/strict';

export async function fractionMetrics(p,q,rows,spacing=false,widthTolerance=.04){
  const peak=[0,0,0],failures=new Map();
  await mixedMath(p,q,rows,(actual,ref,why)=>{
    if(spacing){
      // The surrounding lines absorb the additional height and depth
      // only when the formula exceeds the normal line box.
      const before=Math.max(0,ref.above-11.8)*actual.unit;
      const after=Math.max(0,ref.below-4.7)*actual.unit;
      assert.ok(Math.abs(actual.before-actual.line-before)<1,why);
      assert.ok(Math.abs(actual.after-actual.line-after)<1,why);
    }
    for(const [i,key] of ['width','above','below'].entries()){
      const diff=Math.abs(actual[key]-ref[key]);
      peak[i]=Math.max(peak[i],diff);
      // Gecko's fraction rule is at least one CSS pixel. Below 25px
      // math size, each side can gain half of the extra thickness.
      const extra=i&&actual[key]>ref[key]&&process.env.RILLMARK_ENGINE==='firefox'?
        Math.max(0,1/actual.unit-.4)/2:0;
      if(diff>(i ? .04+extra : widthTolerance))failures.set(ref.tex,[key,actual[key],ref[key]]);
    }
  },':scope > mfrac');
  if(process.env.RILLMARK_MATH_METRICS)console.log('Maximum errors in pt',peak,'failed formulas',failures.size);
  assert.equal(failures.size,0,JSON.stringify([...failures]));
}
