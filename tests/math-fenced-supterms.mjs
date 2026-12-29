import {test} from './browser.mjs';
import {termFences} from './helpers/term-fences.mjs';

// TeX Live 2026, 10pt article and amsmath. Use two textstyle hboxes
// when the right delimiter carries an exponent, with and without it.
const rows=[
  ["\\left(x^2\\right)",19.36812,8.50005,3.50006,null,["x^2"]],
  ["\\left(x^2+y^2\\right)",41.33798,8.50005,3.50006,null,["x^2","y^2"]],
  ["\\left[x^2+y^2\\right]",40.50464,8.50005,3.50006,null,["x^2","y^2"]],
  ["\\left(x^2-y^2\\right)",41.33798,8.50005,3.50006,null,["x^2","y^2"]],
  ["\\left(x^2+1\\right)^2",41.0764,10.53896,3.50006,36.59027,["x^2"]],
  ["\\left(1-x^2\\right)^n",42.0336,9.04173,3.50006,36.59027,["x^2"]],
  ["\\left[x^2-1\\right]",35.75693,8.50005,3.50006,null,["x^2"]],
  ["\\left\\{1+x^2\\right\\}",39.09027,8.50005,3.50006,null,["x^2"]],
  ["\\left\\langle x^2\\right\\rangle",19.64586,8.50005,3.50006,null,["x^2"]],
  ["\\left|x^2-y^2\\right|",38.83792,8.50006,3.50006,null,["x^2","y^2"]],
  ["\\left\\lVert x^2\\right\\rVert",21.31255,8.50006,3.50006,null,["x^2"]],
  ["\\left\\lVert x^2\\right\\rVert^2",25.79868,10.53897,3.50006,21.31255,["x^2"]],
  ["\\left(x^n\\right)",18.9364,7.5,2.5,null,["x^n"]],
  ["\\left(x^i\\right)",18.21127,8.50005,3.50006,null,["x^i"]],
  ["\\left(x^j\\right)",19.09555,8.50005,3.50006,null,["x^j"]],
  ["\\left(x^k\\right)",19.80215,8.50005,3.50006,null,["x^k"]],
  ["\\left(x^t\\right)",17.01392,7.93448,2.5,null,["x^t"]],
  ["\\left(x^N\\right)",22.46672,8.50005,3.50006,null,["x^N"]],
  ["\\left(x^y\\right)",18.29982,7.5,2.5,null,["x^y"]],
  ["\\left(y^n\\right)^2",22.96886,9.53891,2.5,18.48273,["y^n"]],
  ["\\left(x^2+y^2\\right)^n",46.78131,9.04173,3.50006,41.33798,["x^2","y^2"]],
  ["\\left(x^m+y^n\\right)^2",48.50238,9.53891,2.5,44.01625,["x^m","y^n"]],
  ["\\left(x^i+y^j\\right)^2",44.3947,10.53896,3.50006,39.90857,["x^i","y^j"]],
  ["\\left(x_i+y^2\\right)",40.18114,8.50005,3.50006,null,["x_i","y^2"]],
  ["\\left(x^2+y_i\\right)",39.82236,8.50005,3.50006,null,["x^2","y_i"]],
  ["\\left(x_j-y^2\\right)^2",45.55154,10.53896,3.50006,41.06541,["x_j","y^2"]],
  ["\\left(x^n+x_i\\right)^2",44.68922,9.53891,2.5,40.2031,["x^n","x_i"]],
  ["\\left(0,x^2\\right)",28.81255,8.50005,3.50006,null,["x^2"]],
  ["\\left[x^2,y^2\\right]",32.72691,8.50005,3.50006,null,["x^2","y^2"]],
  ["\\left(x^2,\\infty\\right)",33.81255,8.50005,3.50006,null,["x^2"]],
  ["\\left(x^n,\\frac12\\right)",31.15585,8.50005,3.50006,null,["x^n"]],
  ["\\left(x^2+\\frac12\\right)",37.97638,8.50005,3.50006,null,["x^2"]],
  ["\\left(x^2+\\frac12\\right)^2",42.46251,10.53896,3.50006,37.97638,["x^2"]],
  ["\\left(\\frac12-x^2\\right)^n",43.41971,9.04173,3.50006,37.97638,["x^2"]],
  ["\\left(\\frac{a_i}{b_j}+y^2\\right)^2",48.30594,13.53899,6.50009,43.81981,["y^2"]],
  ["\\left|x^2\\right|^2",21.35419,10.53897,3.50006,16.86806,["x^2"]],
  ["\\left\\lVert x^n\\right\\rVert^2",25.64476,9.53891,2.5,21.15863,["x^n"]],
  ["\\left(T^2-Q^2\\right)^2",49.98544,10.53896,3.50006,45.49931,["T^2","Q^2"]],
  ["\\left(-x^2\\right)",27.14592,8.50005,3.50006,null,["x^2"]],
  ["\\left(x^n+y\\right)",36.42014,7.5,2.5,null,["x^n"]],
  ["\\left(x^2+y\\right)",36.85185,8.50005,3.50006,null,["x^2"]],
  ["\\left(x^n+y^2\\right)^n",47.73851,9.04173,3.50006,42.29518,["x^n","y^2"]]
];

await test(async(p,k,f,q)=>termFences(p,q,rows,'fenced-supterms'));
console.log('fenced-supterms: script baselines, delimiter ink and outer exponent positions follow TeX');
