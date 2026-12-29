import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article + amsmath,amssymb. Widths in pt using
// \setbox0=\hbox{$\displaystyle\sqrt[<index>]{x}$}\typeout{\the\wd0}.
// amsmath's \r@@t starts the scriptscript index at 5mu, i.e. 5/18 em.
const widths=[
  15.14307,14.43759,14.51805,14.96944,14.656,15.28137,14.95323,15.4087,13.93877,14.50677,15.14249,13.67256,17.41106,
  15.67491,14.78484,14.96947,14.74489,14.80106,14.62164,14.08923,15.50131,15.06145,16.4504,15.22928,15.10312,14.8994,
  16.45155,16.68938,16.59113,16.99391,16.56265,16.47585,16.59113,17.19458,14.7883,15.61122,17.30571,16.04875,18.23625,
  17.19458,16.6821,16.51576,16.68208,16.42897,15.80568,16.3005,16.53552,16.79878,18.53493,17.21892,16.7814,16.32654
];
const letters=Array.from('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ');
const samples=[
  ["\\sqrt[3]{x}",14.67375],
  ["\\sqrt[n]{x}",15.67491],
  ["\\sqrt[5]{2}",13.9585],
  ["\\sqrt[n]{2}",14.95966],
  ["\\sqrt[8]{A}",16.4585],
  ["\\sqrt[3]{\\pi}",15.01753],
  ["\\sqrt[3]{\\alpha}",15.39252],
  ["\\sqrt[3]{y}",14.22008],
  ["\\sqrt[k]{x}",15.14249],
  ["\\sqrt[m]{12.5}",29.47362],
  ["\\sqrt[i]{x}",13.93877],
  ["\\sqrt[t]{x}",14.08923],
  ["\\sqrt[4]{2}",13.9585],
  ...letters.map((s,i)=>['\\sqrt['+s+']{x}',widths[i]])
];
const source=samples.map(([expr])=>'$$'+expr+'$$').join('\n\n')+
  '\n\n行内 $a\\sqrt[3]{x}b$ 与 $a\\sqrt[n]{2}b$';
await test(async(p,k,f,q)=>{
  await q('#inline').click();
  await p.evaluate(text=>loadFile({name:'indices.md',text}),source);
  const measure=async doc=>{
    const root=doc.locator('math');
    for(const size of [16,24,36]){
      const data=await root.evaluateAll(async(ms,px)=>{
        for(const m of ms)m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
        ms[0].getBoundingClientRect();await document.fonts.ready;
        const box=e=>e.getBoundingClientRect();
        return ms.map(m=>{
          const r=m.querySelector('mroot'),base=box(r.firstElementChild),degree=box(r.lastElementChild);
          const left=(r.previousElementSibling?box(r.previousElementSibling).right:box(m).left);
          const right=(r.nextElementSibling?box(r.nextElementSibling).left:box(m).right);
          return [(right-left)/px,(degree.left-left)/px,(right-base.right)/px,(base.left-degree.right)/px];
        });
      },size);
      assert.equal(data.length,samples.length+2);
      data.forEach(([width,offset,gap,room],i)=>{
        const [expr,pt]=samples[i]??samples[i===samples.length?0:3];
        const message=JSON.stringify({expr,size,width,offset,gap,room,pt});
        const tolerance=(i<4||i>=samples.length) ? .003 : .074;
        assert.ok(Math.abs(width-pt/10)<tolerance,message);
        assert.ok(Math.abs(offset-5/18)<.004,message);
        assert.ok(Math.abs(gap)<.004&&room>.16,message);
      });
    }
  };
  await measure(q('#paper'));
  const save=p.waitForEvent('download');await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await save).path(),'utf8');
  const copy=await p.context().browser().newPage();
  try{await copy.setContent(html);await measure(copy)}finally{await copy.close()}
  assert.equal(await p.evaluate(()=>state.text),source);
});
console.log('Short index starts at 5mu for 52 Latin letters and ordinary roots, also in offline HTML');
