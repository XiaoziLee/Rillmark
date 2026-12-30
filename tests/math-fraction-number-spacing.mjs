import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{1\\,000}{2}",19.71025,8.44843,3.44841],
  ["\\frac{1\\,234.56}{10\\,000}",30.05751,8.44843,3.44841],
  ["\\frac{1\\,234\\,567}{-1\\,000.0}",33.03438,8.44843,4.28175],
  ["\\frac{3.141\\,592\\,653}{1}",47.36777,8.44843,3.44841],
  ["\\frac{\\sqrt{12\\,345}}{2}",30.26585,10.43994,3.44841],
  ["\\frac{(2\\,000+1)x}{2}",40.62006,10.09998,3.44841],
  ["\\frac{1\\thinspace 000}{3}",19.71025,8.44843,3.44841],
  ["\\frac{1\\,2}{3}",11.73799,8.44843,3.44841],
  ["\\frac{1\\,002}{3\\,000.00}",30.05751,8.44843,3.44841],
  ["\\frac{1}{1\\,000\\,000}",33.03438,8.44843,3.44841],
  ["\\frac{1}{-12\\,345.678}",44.27979,8.44843,4.28175],
  ["\\tfrac{0.001\\,23}{45\\,000}",30.05751,8.44843,3.44841],
  ["\\frac{1\\,000\\,000\\,000}{5}",46.3585,8.44843,3.44841],
  ["\\frac{0.000\\,000\\,001}{2}",47.36777,8.44843,3.44841],
  ["\\frac{1}{(123\\,456-1)}",44.16869,8.44843,5.19841],
  ["\\frac{1}{\\sqrt{10\\,000}}",30.26585,8.44843,5.43994],
  ["\\frac{2\\,000x+7}{1}",34.37003,8.44843,3.44841],
  ["\\frac{10\\,000}{10\\,000}",23.69638,8.44843,3.44841],
  ["\\frac{1}{2\\,500.50x}",34.59224,8.44843,3.44841],
  ["\\frac{1\\,024+2\\,048}{2}",43.15942,8.44843,3.44841],
  ["\\frac{12\\,345\\,678.00}{0.5}",47.36777,8.44843,3.44841],
  ["\\frac{100\\,000\\,000}{1\\,000\\,000}",41.00664,8.44843,3.44841],
  ["\\frac{123.000\\,101}{456.000\\,120}",42.0159,8.44843,3.44841],
  ["\\frac{100\\,001}{3.14\\,15}",27.68251,8.44843,3.44841],
  ["\\frac{\\sqrt{0.1\\,23}}{n}",28.65472,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{0.1\\,23}}",28.65472,8.44843,5.43994],
  ["\\frac{\\sqrt{1\\,000\\,000}}{n}",39.60385,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{1\\,000\\,000}}",39.60385,8.44843,5.43994],
  ["\\frac{\\sqrt{12\\,345.00}}{n}",40.61311,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{12\\,345.00}}",40.61311,8.44843,5.43994],
  ["\\frac{\\sqrt{1\\,000x}}{n}",30.81445,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{1\\,000x}}",30.81445,8.44843,5.43994],
  ["\\frac{\\sqrt{1\\,000+x}}{n}",36.95337,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{1\\,000+x}}",36.95337,8.44843,5.43994],
  ["\\frac{\\sqrt{1\\,000x^2}}{n}",34.71729,10.77087,3.44841],
  ["\\frac{1}{\\sqrt{1\\,000x^2}}",34.71729,8.44843,5.43994]
];
await test(async(p,k,f,q)=>{
  const peak=[0,0,0],failures=new Map();
  await mixedMath(p,q,rows,(actual,ref)=>{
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
  const spaces=await q('#paper math').evaluateAll(ms=>ms.map(m=>
    Array.from(m.querySelectorAll('mspace'),n=>n.getAttribute('width'))));
  for(const [i,[tex]] of rows.entries()){
    const count=tex.match(/\\(?:,|thinspace)/g).length;
    assert.deepEqual(spaces[i],Array(count).fill('0.19511em'),tex);
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Maximum errors in pt',peak,'failed formulas',failures.size);
  assert.equal(failures.size,0,JSON.stringify([...failures]));
});
console.log('Explicit thin spaces between digits in inline fractions follow TeX script metrics in prose and HTML');
