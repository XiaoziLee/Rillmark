import {test,browserType} from './browser.mjs';
import assert from 'node:assert/strict';

// TeX Live 2026, article 10pt + amsmath. For each symbol c, read
// \wd0, \ht0 and \dp0 after \setbox0=\hbox{$\sqrt{c}$} in text style.
// Width includes the italic correction underneath the rule.
const samples=[
  ["a",13.61925,8.00272,2.39725],
  ["b",12.62502,9.32217,1.07779],
  ["c",12.66092,8.00272,2.39725],
  ["d",13.53822,9.32217,1.07779],
  ["e",12.98962,8.00272,2.39725],
  ["f",14.30562,8.34995,2.05002],
  ["g",13.46182,7.0305,3.36946],
  ["h",14.09494,9.32217,1.07779],
  ["i",11.77849,9.14757,1.2524],
  ["j",13.02385,8.17535,2.22461],
  ["k",13.8542,9.32217,1.07779],
  ["l",11.51393,9.32217,1.07779],
  ["m",17.1135,8.00272,2.39725],
  ["n",14.33571,8.00272,2.39725],
  ["o",13.18059,8.00272,2.39725],
  ["p",13.36461,7.0305,3.36946],
  ["q",13.15627,7.0305,3.36946],
  ["r",13.12273,8.00272,2.39725],
  ["s",13.02086,8.00272,2.39725],
  ["t",11.94447,8.92534,1.47462],
  ["u",14.05794,8.00272,2.39725],
  ["v",13.53937,8.00272,2.39725],
  ["w",15.76161,8.00272,2.39725],
  ["x",14.04863,8.00272,2.39725],
  ["y",13.59496,7.0305,3.36946],
  ["z",13.42366,8.00272,2.39725],
  ["A",15.83337,9.2666,1.13336],
  ["B",16.42017,9.2666,1.13336],
  ["C",16.19585,9.2666,1.13336],
  ["D",16.8903,9.2666,1.13336],
  ["E",16.29167,9.2666,1.13336],
  ["F",16.15282,9.2666,1.13336],
  ["G",16.19585,9.2666,1.13336],
  ["H",17.45833,9.2666,1.13336],
  ["I",13.5139,9.2666,1.13336],
  ["J",14.8403,9.2666,1.13336],
  ["K",17.54169,9.2666,1.13336],
  ["L",15.13893,9.2666,1.13336],
  ["M",19.12502,9.2666,1.13336],
  ["N",17.45833,9.2666,1.13336],
  ["O",16.2389,9.2666,1.13336],
  ["P",16.1424,9.2666,1.13336],
  ["Q",16.2389,8.29439,2.10558],
  ["R",16.00351,9.2666,1.13336],
  ["S",15.04167,9.2666,1.13336],
  ["T",15.56601,9.2666,1.13336],
  ["U",16.25139,9.2666,1.13336],
  ["V",16.38892,9.2666,1.13336],
  ["W",19.1667,9.2666,1.13336],
  ["X",17.40279,9.2666,1.13336],
  ["Y",16.36115,9.2666,1.13336],
  ["Z",15.87503,9.2666,1.13336],
  ["0",13.33337,9.07217,1.32779],
  ["1",13.33337,9.07217,1.32779],
  ["2",13.33337,9.07217,1.32779],
  ["3",13.33337,9.07217,1.32779],
  ["4",13.33337,9.07217,1.32779],
  ["5",13.33337,9.07217,1.32779],
  ["6",13.33337,9.07217,1.32779],
  ["7",13.33337,9.07217,1.32779],
  ["8",13.33337,9.07217,1.32779],
  ["9",13.33337,9.07217,1.32779],
  ["\\alpha",14.7674,8.00272,2.39725],
  ["\\beta",14.51738,8.34995,2.05002],
  ["\\gamma",14.06621,7.0305,3.36946],
  ["\\delta",13.15627,9.32217,1.07779],
  ["\\epsilon",12.3924,8.00272,2.39725],
  ["\\zeta",13.44621,8.34995,2.05002],
  ["\\eta",13.65744,7.0305,3.36946],
  ["\\theta",13.30559,9.32217,1.07779],
  ["\\iota",11.87273,8.00272,2.39725],
  ["\\kappa",14.09494,8.00272,2.39725],
  ["\\lambda",14.16672,9.32217,1.07779],
  ["\\mu",14.35884,7.0305,3.36946],
  ["\\nu",13.90974,8.00272,2.39725],
  ["\\xi",13.16844,8.34995,2.05002],
  ["\\pi",14.39241,8.00272,2.39725],
  ["\\rho",13.50351,7.0305,3.36946],
  ["\\sigma",14.40627,8.00272,2.39725],
  ["\\tau",13.83684,8.00272,2.39725],
  ["\\upsilon",14.09494,8.00272,2.39725],
  ["\\phi",14.2917,8.34995,2.05002],
  ["\\chi",14.59027,7.0305,3.36946],
  ["\\psi",15.20605,8.34995,2.05002],
  ["\\omega",14.91667,8.00272,2.39725]
];
const text=samples.map(([s])=>'$\\sqrt{'+s+'}$').join(' ');
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(text=>{state.inline=true;loadFile({name:'单个符号.md',text})},text);
  const roots=q('#paper msqrt');
  assert.equal(await roots.count(),samples.length);
  const at=text.indexOf('\\sqrt{V}');
  await roots.nth(samples.findIndex(([s])=>s==='V')).click();
  assert.deepEqual(await f.evaluate(el=>[el.selectionStart,el.selectionEnd]),[at,at+8]);
  await k.type('a');await k.press('Meta+z');await k.press('Escape');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  if(browserType.name()!=='webkit')return;
  for(const px of [16,19.08,24,36,48]){
    const boxes=await q('#paper math').evaluateAll(async(ms,px)=>{
      for(const m of ms){
        m.style.cssText='display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
        m.append(document.createElementNS(m.namespaceURI,'mspace'));
      }
      ms[0].getBoundingClientRect();await document.fonts.ready;
      return ms.map(m=>{
        const box=m.getBoundingClientRect(),y=m.lastChild.getBoundingClientRect().top;
        m.lastChild.remove();
        return [box.width,y-box.top,box.bottom-y].map(n=>10*n/px);
      });
    },px);
    assert.equal(boxes.length,samples.length);
    const differences=boxes.map((box,i)=>{
      const [symbol,...expected]=samples[i];
      const errors=expected.map((ref,k)=>Math.abs(ref-box[k]));
      const why=JSON.stringify({px,symbol,expected,box});
      assert.ok(errors[0]<.08&&Math.max(...errors)<.22,why);
      return errors;
    });
    console.log(px+'px: '+samples.length+' symbols, maximum error '+Math.max(...differences.flat()).toFixed(3)+'pt');
  }
});
console.log('Inline roots retain symbol advances and distinct TeX heights and depths through editing');
