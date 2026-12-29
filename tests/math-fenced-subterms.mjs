import {test} from './browser.mjs';
import {termFences} from './helpers/term-fences.mjs';

// TeX Live 2026, 10pt article and amsmath. Use two textstyle hboxes
// when the right delimiter carries an exponent, with and without it.
const rows=[
  ["\\left(x_i\\right)",16.82236,7.5,2.5,null,["x_i"]],
  ["\\left[x_i\\right]",14.60013,7.5,2.5,null,["x_i"]],
  ["\\left\\lVert x_i\\right\\rVert",19.04459,7.5,2.5,null,["x_i"]],
  ["\\left\\{x_i\\right\\}",19.04459,7.5,2.5,null,["x_i"]],
  ["\\left\\langle x_i\\right\\rangle",16.82236,7.5,2.5,null,["x_i"]],
  ["\\left(x_i\\right)^2",21.30849,9.53891,2.5,16.82236,["x_i"]],
  ["\\left(x_j\\right)^2",22.19276,9.53891,2.86108,17.70663,["x_j"]],
  ["\\left(y_j\\right)^2",21.38031,9.53891,2.86108,16.89418,["y_j"]],
  ["\\left(y_i\\right)^2",20.49603,9.53891,2.5,16.0099,["y_i"]],
  ["\\left(x_i+y_i\\right)",37.2766,7.5,2.5,null,["x_i","y_i"]],
  ["\\left(x_i-y_i\\right)^2",41.76273,9.53891,2.5,37.2766,["x_i","y_i"]],
  ["\\left\\lVert x_i-y_i\\right\\rVert",39.49883,7.5,2.5,null,["x_i","y_i"]],
  ["\\left\\lVert x_i-y_i\\right\\rVert^2",43.98495,9.53891,2.5,39.49883,["x_i","y_i"]],
  ["\\left\\lVert x_i\\right\\rVert^2",23.53072,9.53891,2.5,19.04459,["x_i"]],
  ["\\left\\lVert x_j\\right\\rVert",19.92886,7.5,2.86108,null,["x_j"]],
  ["\\left\\lVert x_j\\right\\rVert^n",25.3722,8.04169,2.86108,19.92886,["x_j"]],
  ["\\left(f_i-g_j\\right)^n",42.65166,8.04169,2.86108,37.20833,["f_i","g_j"]],
  ["\\left(x_i+x_j\\right)^2",43.45946,9.53891,2.86108,38.97333,["x_i","x_j"]],
  ["\\left(x_i+1\\right)^k",38.96468,9.8889,2.5,34.04451,["x_i"]],
  ["\\left(1+x_i\\right)^n",39.48784,8.04169,2.5,34.04451,["x_i"]],
  ["\\left[x_i+x_j\\right]",36.7511,7.5,2.86108,null,["x_i","x_j"]],
  ["\\left[x_1-x_0\\right]^n",43.62384,8.04169,2.5,38.18051,["x_1","x_0"]],
  ["\\left(x_n\\right)^2",23.42253,9.53891,2.5,18.9364,["x_n"]],
  ["\\left(x_j\\right)",17.70663,7.5,2.86108,null,["x_j"]],
  ["\\left(-x_i\\right)",24.60016,7.5,2.5,null,["x_i"]],
  ["\\left(-x_j\\right)",25.48444,7.5,2.86108,null,["x_j"]],
  ["\\left(x_i,y_j\\right)",30.38315,7.5,2.86108,null,["x_i","y_j"]],
  ["\\left[x_i,x_j\\right)",30.08449,7.5,2.86108,null,["x_i","x_j"]],
  ["\\left(0,x_n\\right]",27.26971,7.5,2.5,null,["x_n"]],
  ["\\left[a_i,b_i\\right]",26.2361,7.5,2.5,null,["a_i","b_i"]],
  ["\\left(-\\infty,x_i\\right]",37.93347,7.5,2.5,null,["x_i"]],
  ["\\left(0,x_j\\right)",27.15106,7.5,2.86108,null,["x_j"]],
  ["\\left(x_k+\\frac12\\right)^2",42.89655,10.53896,3.50006,38.41042,["x_k"]],
  ["\\left(\\frac12-x_i\\right)^2",41.30566,10.53896,3.50006,36.81953,["x_i"]],
  ["\\left(x_i+\\frac{a_i}{b_j}\\right)^2",47.60277,13.53899,6.50009,43.11664,["x_i"]],
  ["\\left(\\frac{a_i}{b_j}-y_j\\right)",43.18846,11.50008,6.50009,null,["y_j"]],
  ["\\left(T_2-Q_1\\right)^2",47.20763,9.53891,2.5,42.7215,["T_2","Q_1"]],
  ["\\left|x_i-y_j\\right|",35.93864,7.5,2.86108,null,["x_i","y_j"]],
  ["\\left|x_i\\right|^2",19.08626,9.53891,2.5,14.60013,["x_i"]],
  ["\\left|x_j\\right|",15.4844,7.5,2.86108,null,["x_j"]],
  ["\\left\\lVert T_2\\right\\rVert^2",24.81604,9.53891,2.5,20.32991,["T_2"]],
  ["\\left(X_i-Y_j\\right)^n",47.0764,8.04169,2.86108,41.63307,["X_i","Y_j"]]
];

await test(async(p,k,f,q)=>termFences(p,q,rows,'fenced-subterms'));
console.log('fenced-subterms: script baselines, delimiter ink and outer exponent positions follow TeX');
