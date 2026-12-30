import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// TeX Live 2026, article 10pt and amsmath, textstyle. Width, height and
// depth in pt. Exercise both script anchors, including upright capitals.
const rows=[
  ["\\lambda_\\pm",12.58337,6.94444,2.33333],
  ["\\beta_k",10.57642,6.94444,1.94444],
  ["\\alpha_i^2",10.92017,8.14003,2.60292],
  ["\\alpha^2",10.92017,8.14003,0],
  ["\\gamma_0",9.66344,4.30554,1.94444],
  ["\\beta_0^2",10.67015,8.14003,2.4821],
  ["\\Omega_i^2",11.70836,8.14003,2.60292],
  ["\\Delta^2",12.81949,8.14003,0],
  ["\\sigma_{ij}^2",12.75697,8.14003,3.96402],
  ["\\alpha_\\pm",13.14703,4.30554,2.33333],
  ["\\beta^2",10.67015,8.14003,1.94444],
  ["\\gamma_i^2",10.21898,8.14003,2.60292],
  ["\\delta_{n+1}",20.01282,6.94444,2.33333],
  ["\\epsilon_0",8.54517,4.30554,1.49998],
  ["\\varepsilon_\\pm",11.4132,4.30554,2.33333],
  ["\\zeta^2",9.59898,8.14003,1.94444],
  ["\\eta_i^2",9.81021,8.14003,2.60292],
  ["\\theta_{n+1}",20.26282,6.94444,2.33333],
  ["\\vartheta_0",10.40053,6.94444,1.49998],
  ["\\iota_\\pm",10.28938,4.30554,2.33333],
  ["\\kappa^2",10.24771,8.14003,0],
  ["\\lambda_i^2",10.31949,8.14003,2.60292],
  ["\\mu_{n+1}",21.59386,4.30554,2.33333],
  ["\\nu_0",9.42595,4.30554,1.49998],
  ["\\xi_\\pm",11.12503,6.94444,2.33333],
  ["\\pi^2",10.54518,8.14003,0],
  ["\\varpi_i^2",13.04521,8.14003,2.60292],
  ["\\rho_{n+1}",20.73853,4.30554,2.33333],
  ["\\varrho_0",9.65628,4.30554,1.94444],
  ["\\sigma_\\pm",12.46414,4.30554,2.33333],
  ["\\varsigma^2",8.9132,8.14003,0.97223],
  ["\\tau_i^2",9.98961,8.14003,2.60292],
  ["\\upsilon_{n+1}",20.97118,4.30554,2.33333],
  ["\\phi_0",10.44447,6.94444,1.94444],
  ["\\varphi_\\pm",13.29169,4.30554,2.33333],
  ["\\chi^2",10.74304,8.14003,1.94444],
  ["\\psi_i^2",11.35883,8.14003,2.60292],
  ["\\omega_{n+1}",21.79291,4.30554,2.33333],
  ["\\Gamma_0",10.73615,6.83331,1.49998],
  ["\\Delta_\\pm",15.08337,6.83331,2.33333],
  ["\\Theta^2",12.26393,8.14003,0],
  ["\\Lambda_i^2",11.43057,8.14003,2.60292],
  ["\\Xi_{n+1}",22.23506,6.83331,2.33333],
  ["\\Pi_0",11.98615,6.83331,1.49998],
  ["\\Sigma_\\pm",13.97224,6.83331,2.33333],
  ["\\Upsilon^2",12.26393,8.14003,0],
  ["\\Phi_i^2",11.70836,8.14003,2.60292],
  ["\\Psi_{n+1}",23.34618,6.83331,2.33333],
  ["\\Omega_0",11.70836,6.83331,1.49998]
];
await test(async(p,k,f,q)=>{
  const peak=[0,0,0];
  await mixedMath(p,q,rows,(actual,ref,why)=>{
    for(const [i,key] of ['width','above','below'].entries()){
      const diff=Math.abs(actual[key]-ref[key]);
      peak[i]=Math.max(peak[i],diff);
      assert.ok(diff<.08,why);
    }
  });
  // Measuring the outer box alone misses a superscript that collides
  // with the ascending stem. Check the actual glyph positions as well.
  const pairs=await q('#paper math msubsup').evaluateAll(nodes=>nodes.map(node=>{
    const [base,lower,upper]=node.children;
    const unit=parseFloat(getComputedStyle(node.closest('math')).fontSize);
    const offset=n=>(n.querySelector('mi,mn').getBoundingClientRect().left-base.getBoundingClientRect().left)/unit;
    return [base.textContent,offset(lower),offset(upper)];
  }));
  for(const [glyph,lo,hi] of [['β',.5656,.6184],['α',.6397,.6434],['Ω',.7222,.7222]]){
    const item=pairs.find(([c])=>c===glyph);
    assert.ok(item&&Math.abs(item[1]-lo)<.005&&Math.abs(item[2]-hi)<.005,JSON.stringify(pairs));
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Greek variable script errors in pt',peak);
});
console.log('Greek script origins and dimensions match TeX in prose and in offline HTML');
