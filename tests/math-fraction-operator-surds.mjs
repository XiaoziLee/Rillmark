import {test} from './browser.mjs';
import {checkSurds} from './helpers/check-surds.mjs';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{\\sqrt{x\\times z}}{2}",23.8619,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{x\\times z}}",23.8619,8.44843,5.43994],
  ["\\frac{\\sqrt{x\\cdot z}}{2}",19.98688,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{x\\cdot z}}",19.98688,8.44843,5.43994],
  ["\\frac{\\sqrt{x\\pm z}}{2}",23.8619,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{x\\pm z}}",23.8619,8.44843,5.43994],
  ["\\frac{\\sqrt{x\\mp z}}{2}",23.8619,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{x\\mp z}}",23.8619,8.44843,5.43994],
  ["\\frac{\\sqrt{x\\div z}}{2}",23.8619,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{x\\div z}}",23.8619,8.44843,5.43994],
  ["\\frac{\\sqrt{x\\ast z}}{2}",21.7091,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{x\\ast z}}",21.7091,8.44843,5.43994],
  ["\\frac{\\sqrt{x\\circ z}}{2}",21.7091,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{x\\circ z}}",21.7091,8.44843,5.43994],
  ["\\frac{\\sqrt{x/ z}}{2}",23.47299,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{x/ z}}",23.47299,8.44843,8.49994],
  ["\\frac{\\sqrt{x\\cdot z}}{\\sqrt{x/z}}",23.47299,10.43994,8.49994],
  ["\\frac{\\sqrt{x^2\\times y^2}}{2}",33.63051,13.49994,3.44841],
  ["\\tfrac{\\sqrt{2\\cdot 3}}{\\sqrt{6\\div 7}}",23.19174,10.43994,5.43994],
  ["\\frac{1}{\\sqrt{1\\pm x^2}}",27.64317,8.44843,5.43994],
  ["\\frac{1}{\\sqrt{1\\mp x^2}}",27.64317,8.44843,5.43994],
  ["\\frac{\\sqrt{u\\circ v}}{\\sqrt{u\\ast v}}",22.04594,10.43994,5.43994],
  ["\\frac{1}{\\sqrt{a/b+c/d}}",40.65765,8.44843,8.49994],
  ["\\frac{\\sqrt{x_i\\cdot y_i}}{2a}",26.27048,10.43994,3.44841],
  ["\\frac{\\sqrt{a\\times b+c\\times d}}{4}",43.19934,10.43994,3.44841],
  ["\\frac{\\sqrt{x,z}}{2}",19.98688,10.43994,3.44841]
];
await test((p,k,f,q)=>checkSurds(p,q,rows,'operator-surds'));
console.log('Binary operators and slashes determine the radical bar clearance in inline fractions');
