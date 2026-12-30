import {test} from './browser.mjs';
import {checkSurds} from './helpers/check-surds.mjs';

// pdfTeX, 10pt article. Regenerate with tests/bench/verify-fractions.py.
const rows=[
  ["\\frac{\\sqrt{(a+b)}}{n}",30.97661,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{(a+b)}}",30.97661,8.44843,8.49994],
  ["\\frac{\\sqrt{(1-p)}}{n}",31.34187,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{(1-p)}}",31.34187,8.44843,8.49994],
  ["\\frac{\\sqrt{p(1-p)}}{n}",35.46422,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{p(1-p)}}",35.46422,8.44843,8.49994],
  ["\\frac{\\sqrt{n(n+1)}}{n}",36.99509,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{n(n+1)}}",36.99509,8.44843,8.49994],
  ["\\frac{\\sqrt{(x-a)^2}}{n}",36.0086,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{(x-a)^2}}",36.0086,8.44843,8.49994],
  ["\\frac{\\sqrt{(x-a)^2+(y-b)^2}}{n}",66.37381,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{(x-a)^2+(y-b)^2}}",66.37381,8.44843,8.49994],
  ["\\frac{\\sqrt{(x^2+y^2)}}{n}",39.76944,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{(x^2+y^2)}}",39.76944,8.44843,8.49994],
  ["\\frac{\\sqrt{(1+\\alpha)(1-\\alpha)}}{n}",53.99213,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{(1+\\alpha)(1-\\alpha)}}",53.99213,8.44843,8.49994],
  ["\\frac{\\sqrt{[1+x^2]}}{n}",33.82376,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{[1+x^2]}}",33.82376,8.44843,8.49994],
  ["\\frac{\\sqrt{(a+b)_i}}{n}",34.14445,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{(a+b)_i}}",34.14445,8.44843,8.49994],
  ["\\frac{\\sqrt{\\lbrace x+y\\rbrace}}{n}",33.9082,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{\\lbrace x+y\\rbrace}}",33.9082,8.44843,8.49994],
  ["\\frac{\\sqrt{\\langle x,y\\rangle}}{n}",28.42206,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{\\langle x,y\\rangle}}",28.42206,8.44843,8.49994],
  ["\\frac{\\sqrt{\\lfloor x\\rfloor}}{n}",22.60143,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{\\lfloor x\\rfloor}}",22.60143,8.44843,8.49994],
  ["\\frac{\\sqrt{\\lceil x\\rceil}}{n}",22.60143,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{\\lceil x\\rceil}}",22.60143,8.44843,8.49994],
  ["\\frac{\\sqrt{\\lvert x\\rvert}}{n}",20.01808,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{\\lvert x\\rvert}}",20.01808,8.44843,8.49994],
  ["\\frac{\\sqrt{\\lVert x\\rVert^2}}{n}",27.36537,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{\\lVert x\\rVert^2}}",27.36537,8.44843,8.49994],
  ["\\frac{\\sqrt{((x+1)y)^2}}{n}",46.10277,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{((x+1)y)^2}}",46.10277,8.44843,8.49994]
];
await test((p,k,f,q)=>checkSurds(p,q,rows,'group-surds'));
console.log('Fixed groups and their scripts set the size of a radical in a text fraction');
