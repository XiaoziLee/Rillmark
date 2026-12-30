import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX, TeX Live 2026, 10pt article with amsmath and amssymb.
// Measure \wd0, \ht0, \dp0 of \setbox0=\hbox{$\textstyle ...$} in points.
const rows=[
  ["\\frac{d\\theta}{dt}",10.58714,8.79842,3.44841],
  ["\\frac{\\mathrm{d}\\theta}{\\mathrm{d}t}",10.84096,8.79842,3.44841],
  ["\\frac{\\partial u}{\\partial\\theta}",11.82909,8.79842,3.44841],
  ["\\frac{d^2\\theta}{dt^2}",14.48997,10.17732,3.44841],
  ["\\frac{d\\omega}{dt}",11.85179,8.79842,3.44841],
  ["\\frac{d\\varphi}{dt}",11.82262,9.32217,3.44841],
  ["\\frac{d\\phi}{dt}",11.3712,9.32217,3.44841],
  ["\\frac{\\Delta x}{\\Delta t}",13.5042,8.72066,3.44841],
  ["\\frac{\\Delta v}{\\Delta t}",13.22066,8.72066,3.44841],
  ["\\frac{\\Delta y}{\\Delta x}",13.5042,9.24442,3.44841],
  ["\\frac{\\Delta T}{\\Delta t}",14.76912,8.72066,3.44841],
  ["\\frac{\\Delta\\theta}{\\Delta t}",12.99374,8.79842,3.44841],
  ["\\frac{\\Delta\\omega}{\\Delta t}",14.25839,8.72066,3.44841],
  ["\\frac{2\\pi}{T}",11.3136,8.44843,3.44841],
  ["\\frac{1}{2\\pi}",11.3136,8.44843,3.44841],
  ["\\frac{2\\pi}{\\omega}",11.3136,8.44843,3.44841],
  ["\\frac{2\\pi}{\\lambda}",11.3136,8.44843,3.44841],
  ["\\frac{\\theta}{2}",6.42427,8.79842,3.44841],
  ["\\frac{\\alpha}{\\beta}",7.59875,6.9512,4.80951],
  ["\\frac{\\lambda}{\\mu}",7.26231,8.79842,4.80951],
  ["\\frac{\\Omega}{\\Gamma}",8.10835,8.72066,3.44841],
  ["\\frac{\\sigma^2}{n}",11.18793,10.17732,3.44841],
  ["\\frac{\\omega^2}{2}",11.59175,10.17732,3.44841],
  ["\\frac{\\beta^2}{\\gamma^2}",11.19696,10.70108,4.80951],
  ["\\frac{\\gamma}{\\delta}",7.03107,7.47496,3.44841],
  ["\\frac{\\pi r^2}{2}",15.15855,10.17732,3.44841],
  ["\\frac{\\rho v^2}{2}",14.703,10.70108,3.44841],
  ["\\frac{\\phi}{\\varphi}",7.65974,9.32217,4.80951],
  ["\\frac{\\xi}{\\zeta}",6.49287,9.32217,4.80951],
  ["\\frac{\\epsilon}{\\varepsilon}",6.17813,6.9512,3.44841],
  ["\\frac{\\psi}{\\chi}",7.94286,9.32217,4.80951],
  ["\\frac{\\nu}{\\tau}",6.8969,6.9512,3.44841],
  ["\\frac{\\theta^2}{\\omega^2}",11.59175,10.17732,3.44841],
  ["\\frac{\\eta}{\\kappa}",7.08174,7.47496,3.44841],
  ["\\frac{\\Pi}{\\Sigma}",8.30281,8.72066,3.44841],
  ["\\frac{\\Phi}{\\Psi}",8.53891,8.72066,3.44841],
  ["\\frac{\\Gamma x}{\\Delta t}",11.99031,8.72066,3.44841],
  ["\\frac{\\omega t}{2}",10.70976,8.24287,3.44841],
  ["\\frac{dx}{d\\theta}",11.0976,8.79842,3.44841],
  ["\\frac{d\\theta}{dt}=\\omega",30.50368,8.79842,3.44841],
  ["\\frac{d\\omega}{dt}=\\alpha",31.61905,8.79842,3.44841],
  ["\\frac{\\partial\\theta}{\\partial t}",11.1253,8.79842,3.44841],
  ["\\frac{\\partial^2u}{\\partial\\theta^2}",15.73192,10.17732,3.44841],
  ["\\omega=\\frac{2\\pi}{T}",31.23013,8.44843,3.44841],
  ["\\omega=\\frac{\\Delta\\theta}{\\Delta t}",32.91028,8.79842,3.44841],
  ["v=\\frac{\\Delta x}{\\Delta t}",32.04343,8.72066,3.44841],
  ["a=\\frac{\\Delta v}{\\Delta t}",31.83977,8.72066,3.44841],
  ["\\frac{\\theta}{\\pi}",7.32747,8.79842,3.44841]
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
  if(process.env.RILLMARK_MATH_METRICS)console.log('Maximum errors in pt',peak);
  assert.equal(failures.size,0,JSON.stringify([...failures]));
});
console.log('Greek differentials, finite differences and angular speeds keep 7pt bases in inline fractions');
