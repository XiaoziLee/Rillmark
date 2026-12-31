import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

const ratios=[
  String.raw`\frac{2^{-0.50t}}{2^{-0.25t}}`,
  String.raw`\frac{10^{-123456x}}{0.25^{+0.5t}}`,
  String.raw`\frac{a_{12j}}{\sqrt{x_i^{-0.5t}}}`,
  String.raw`\frac{\sigma_{01.25}^{12}}{E_i^{0.50}}`,
];
const source=ratios.map(tex=>'前 $'+tex+'$ 后').join('\n\n');

await test(async(p,k,f,q)=>{
  await p.evaluate(text=>{state.inline=true;loadFile({name:'Dimming.md',text})},source);
  async function check(root){
    const rows=await root.locator('mfrac').evaluateAll(async fs=>{
      const samples=[];
      for(const px of [16,24,60,112]){
        for(const node of fs)node.closest('math').style.fontSize=px+'px';
        fs[0].getBoundingClientRect();await document.fonts.ready;
        for(const ratio of fs)for(const n of ratio.querySelectorAll('mpadded[width] > mn')){
          const script=n.closest('msup,msub,msubsup');
          if(!script||n.textContent.length===1)continue;
          const deep=!script.firstElementChild.contains(n);
          const unit=parseFloat(getComputedStyle(n).fontSize);
          const r=n.getBoundingClientRect(),box=n.parentElement.getBoundingClientRect();
          const next=n.parentElement.nextElementSibling;
          // A narrow string in a correct outer box still leaves a
          // conspicuous space before the variable in a product.
          const gap=deep&&next?next.getBoundingClientRect().left-r.right:null;
          samples.push({px,deep,text:n.textContent,unit,fill:r.width-box.width,gap});
        }
      }
      return samples;
    });
    for(const px of [16,24,60,112]){
      const group=rows.filter(r=>r.px===px);
      assert.deepEqual(group.map(r=>r.text),
        ['0.50','0.25','10','123456','0.25','0.5','12','0.5','01.25','12','0.50']);
      assert.equal(group.filter(r=>r.gap!=null).length,6);
      for(const r of group){
        const why=JSON.stringify(r);
        assert.ok(Math.abs(r.unit-r.px*(r.deep ? .5 : .7))<.1,why);
        // The 7pt math-italic point advances 2.375pt. Applying the
        // same tracking as a digit adds .00817em for that one point.
        const point=!r.deep&&r.text.includes('.') ? .0082 : 0;
        assert.ok(Math.abs(r.fill)<.12+r.unit*(.006+point),why);
        if(r.gap!=null)assert.ok(Math.abs(r.gap)<.15+r.unit*.12,why);
      }
    }
  }
  await check(q('#paper'));
  const saved=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await saved).path(),'utf8');
  const copy=await p.context().browser().newPage();
  try{await copy.setContent(html);await check(copy)}finally{await copy.close()}
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[source,false]);
});
console.log('Numeric bases and scripts use their TeX advances before the next glyph in the editor and standalone HTML');
