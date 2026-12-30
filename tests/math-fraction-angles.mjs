import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{\\langle x\\rangle}{2}",13.40695,10.09998,3.44841],
  ["\\frac{1}{\\langle x\\rangle}",13.40695,8.44843,5.19841],
  ["\\frac{\\langle u,v\\rangle}{2}",20.22647,10.09998,3.44841],
  ["\\frac{1}{\\langle u,v\\rangle}",20.22647,8.44843,5.19841],
  ["\\frac{\\langle a,b\\rangle^2}{2}",23.00436,11.08998,3.44841],
  ["\\frac{1}{\\langle a,b\\rangle^2}",23.00436,8.44843,5.19841],
  ["\\frac{\\langle x,y\\rangle^n}{2}",24.99269,10.09998,3.44841],
  ["\\frac{1}{\\langle x,y\\rangle^n}",24.99269,8.44843,5.19841],
  ["\\frac{\\langle x_i,y_j\\rangle}{2}",26.74124,10.32219,3.44841],
  ["\\frac{1}{\\langle x_i,y_j\\rangle}",26.74124,8.44843,5.42062],
  ["\\frac{\\langle u+v,w\\rangle}{2}",32.33879,10.09998,3.44841],
  ["\\frac{1}{\\langle u+v,w\\rangle}",32.33879,8.44843,5.19841],
  ["\\frac{\\langle x,y+z\\rangle}{2}",30.3353,10.09998,3.44841],
  ["\\frac{1}{\\langle x,y+z\\rangle}",30.3353,8.44843,5.19841],
  ["\\frac{\\langle x,y,z\\rangle}{2}",26.57138,10.09998,3.44841],
  ["\\frac{1}{\\langle x,y,z\\rangle}",26.57138,8.44843,5.19841],
  ["\\frac{\\langle (x+y),z\\rangle}{2}",36.58533,10.09998,3.44841],
  ["\\frac{1}{\\langle (x+y),z\\rangle}",36.58533,8.44843,5.19841],
  ["\\frac{\\langle\\alpha,\\beta\\rangle}{2}",21.34012,10.09998,3.44841],
  ["\\frac{1}{\\langle\\alpha,\\beta\\rangle}",21.34012,8.44843,5.19841],
  ["\\frac{\\langle u,v\\rangle_i}{2}",23.39432,10.09998,3.44841],
  ["\\frac{1}{\\langle u,v\\rangle_i}",23.39432,8.44843,5.19841],
  ["\\frac{(\\langle u,v\\rangle)}{2}",26.4765,10.09998,3.44841],
  ["\\frac{1}{(\\langle u,v\\rangle)}",26.4765,8.44843,5.19841],
  ["\\frac{\\lvert\\langle x,y\\rangle\\rvert}{2}",24.8387,10.09998,3.44841],
  ["\\frac{1}{\\lvert\\langle x,y\\rangle\\rvert}",24.8387,8.44843,5.19841],
  ["\\frac{\\lVert\\langle u,v\\rangle\\rVert}{2}",28.42093,10.09998,3.44841],
  ["\\frac{1}{\\lVert\\langle u,v\\rangle\\rVert}",28.42093,8.44843,5.19841],
  ["\\frac{(x,y)}{2}",19.8665,10.09998,3.44841],
  ["\\frac{1}{(x,y)}",19.8665,8.44843,5.19841],
  ["\\frac{(x_1,x_2)}{2}",27.90015,10.09998,3.44841],
  ["\\frac{1}{(x_1,x_2)}",27.90015,8.44843,5.19841],
  ["\\frac{[a,b]}{2}",17.1571,10.09998,3.44841],
  ["\\frac{1}{[a,b]}",17.1571,8.44843,5.19841],
  ["\\frac{\\{x,y,z\\}}{2}",28.29361,10.09998,3.44841],
  ["\\frac{1}{\\{x,y,z\\}}",28.29361,8.44843,5.19841],
  ["\\frac{\\sin(x,y)}{2}",29.71516,10.09998,3.44841],
  ["\\frac{1}{\\sin(x,y)}",29.71516,8.44843,5.19841],
  ["\\frac{[(x,y),z]}{2}",30.87698,10.09998,3.44841],
  ["\\frac{1}{[(x,y),z]}",30.87698,8.44843,5.19841],
  ["\\frac{\\langle x,\\lfloor y\\rfloor\\rangle}{2}",27.42204,10.09998,3.44841],
  ["\\frac{1}{\\langle x,\\lfloor y\\rfloor\\rangle}",27.42204,8.44843,5.19841],
  ["\\frac{\\langle x^2,y^2\\rangle}{2}",27.89436,11.08998,3.44841],
  ["\\frac{1}{\\langle x^2,y^2\\rangle}",27.89436,8.44843,5.19841]
];
await test(async(p,k,f,q)=>{
  const peak=[0,0,0],failures=new Map();
  await mixedMath(p,q,rows,(actual,ref)=>{
    for(const [i,key] of ['width','above','below'].entries()){
      const diff=Math.abs(actual[key]-ref[key]);
      peak[i]=Math.max(peak[i],diff);
      if(diff>.08)failures.set(ref.tex,[key,actual[key],ref[key]]);
    }
  });
  if(process.env.RILLMARK_MATH_METRICS)console.log('Maximum errors in pt',peak,'failed formulas',failures.size);
  assert.equal(failures.size,0,JSON.stringify([...failures]));
});
console.log('Inner products, ordered pairs and nested intervals match pdfTeX in both fraction positions');
