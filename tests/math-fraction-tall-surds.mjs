import {test} from './browser.mjs';
import {checkSurds} from './helpers/check-surds.mjs';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{\\sqrt{x^2+y^2}}{2}",33.51941,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{x^2+y^2}}",33.51941,8.44843,8.49994],
  ["\\frac{\\sqrt{y^2}}{a}",18.94293,13.49994,3.44841],
  ["\\frac{\\sqrt{g^2+f^2}}{2}",33.51447,13.49994,3.44841],
  ["\\frac{\\sqrt{x^2+y^2+z^2}}{\\sqrt{a^2+b^2}}",47.66884,13.49994,5.43994],
  ["\\frac{a}{\\sqrt{x^2+y^2}}",33.51941,6.9512,8.49994],
  ["\\frac{\\sqrt{y^2+z^2}}{2}",33.09236,13.49994,3.44841],
  ["\\frac{a}{\\sqrt{y^2+z^2}}",33.09236,6.9512,8.49994],
  ["\\frac{\\sqrt{y^3+1}}{2}",29.06798,13.49994,3.44841],
  ["\\frac{a}{\\sqrt{y^3+1}}",29.06798,6.9512,8.49994],
  ["\\frac{\\sqrt{1-y^2}}{2}",29.17908,13.49994,3.44841],
  ["\\frac{a}{\\sqrt{1-y^2}}",29.17908,6.9512,8.49994],
  ["\\frac{\\sqrt{g^2}}{2}",18.78864,13.49994,3.44841],
  ["\\frac{a}{\\sqrt{g^2}}",18.78864,6.9512,8.49994],
  ["\\frac{\\sqrt{p^2+q^2}}{2}",32.71661,13.49994,3.44841],
  ["\\frac{a}{\\sqrt{p^2+q^2}}",32.71661,6.9512,8.49994],
  ["\\frac{\\sqrt{g^2-h^2}}{2}",33.62323,13.49994,3.44841],
  ["\\frac{a}{\\sqrt{g^2-h^2}}",33.62323,6.9512,8.49994],
  ["\\frac{\\sqrt{y^2-4ac}}{2}",37.09047,13.49994,3.44841],
  ["\\frac{a}{\\sqrt{y^2-4ac}}",37.09047,6.9512,8.49994],
  ["\\frac{\\sqrt{x^2+y^2+z^2}}{2}",47.66884,13.49994,3.44841],
  ["\\frac{a}{\\sqrt{x^2+y^2+z^2}}",47.66884,6.9512,8.49994],
  ["\\frac{\\sqrt{j^2+1}}{2}",28.4748,13.49994,3.44841],
  ["\\frac{a}{\\sqrt{j^2+1}}",28.4748,6.9512,8.49994],
  ["\\frac{\\sqrt{x^2+y^2}}{\\sqrt{p^2+q^2}}",33.51941,13.49994,8.49994],
  ["\\frac{-y\\pm\\sqrt{y^2-4ac}}{2a}",53.89725,13.49994,3.44841],
  ["\\frac{\\sqrt{x^2+y^2}-1}{a+b}",43.75555,13.49994,4.28175],
  ["\\frac{1+\\sqrt{x^2+y^2}}{2a}",43.64445,13.49994,3.44841],
  ["\\frac{1}{1+\\sqrt{x^2+y^2}}",43.64445,8.44843,8.49994],
  ["\\frac{\\sqrt{ab}}{\\sqrt{g^2+1}}",28.91368,10.59032,8.49994]
];
await test((p,k,f,q)=>checkSurds(p,q,rows,'tall-surds'));
console.log('Large fraction radicals leave room for descenders and preserve the 7pt radicand and 5pt powers');
