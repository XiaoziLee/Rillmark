import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {geckoInk} from './support/math-ink.mjs';

// 10pt article, amsmath+amssymb. LaTeX width, height and depth in pt.
// Same \setbox procedure as tests/math-reference.mjs.
const samples=[
  ['\\sqrt{x}',14.04863,8.49092,1.90904],
  ['\\sqrt{y}',13.59496,7.51869,2.88127],
  ['\\sqrt{2}',13.33337,9.56036,.8396],
  ['\\sqrt{256}',23.3334,9.56036,.8396],
  ['\\sqrt{A}',15.83337,9.7548,.64516],
  ['\\sqrt{\\alpha}',14.7674,8.49092,1.90904],
  ['\\sqrt{\\theta}',13.30559,9.81036,.5896],
  ['a\\sqrt{x}b',23.62617,8.49092,1.90904],
  ['\\sqrt{x}+\\sqrt{y}',39.86572,8.49092,2.88127],
  ['\\sqrt{2}\\sqrt{3}',26.66675,9.56036,.8396],
  ['\\sqrt{\\sqrt{x}}',24.04865,13.62918,4.77097],
  ['\\frac{1}{\\sqrt{2}}',15.73337,13.20952,9.2999]
];
const source=samples.map(([x])=>'$$'+x+'$$').join('\n\n')+
  '\n\n行内 $a\\sqrt{x}b$ 和 $\\sqrt{\\beta}+\\sqrt{汉}$';
await test(async(p,k,f,q)=>{
  await q('#inline').click();
  await p.evaluate(text=>loadFile({name:'roots.md',text}),source);
  const measure=async root=>{
    const readings=await root.locator('math').evaluateAll(async maths=>{
      const results=[];
      for(const px of [16,24,36]){
        for(const m of maths)m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
        maths[0].getBoundingClientRect();await document.fonts.ready;
        const data=maths.map(m=>{
          const box=m.getBoundingClientRect();
          const gaps=[...m.querySelectorAll('.rm-short-root')].map(x=>{
            const r=x.parentElement.getBoundingClientRect(),letter=x.getBoundingClientRect();
            return (r.right-letter.right)/parseFloat(getComputedStyle(x).fontSize);
          });
          return {width:box.width/px*10,height:box.height/px*10,gaps};
        });
        // Gecko's inline box exposes intrinsic width but substitutes
        // the font strut for height. Read height in the actual display
        // layout, preserving the independent width and edge checks.
        if(!CSS.supports('display','inline math')){
          for(const m of maths)m.style.removeProperty('display');
          maths.forEach((m,i)=>data[i].height=m.getBoundingClientRect().height/px*10);
        }
        results.push(data);
      }
      return results;
    });
    for(const [j,rows] of readings.entries()){
      const px=[16,24,36][j],ink=await geckoInk(root,px);
      assert.equal(rows.length,samples.length+2);
      samples.forEach(([expr,w,h,d],i)=>{
        const row=rows[i];
        const message=JSON.stringify({expr,row,w,h,d});
        assert.ok(Math.abs(row.width/w-1)<.04,message);
        if(ink[i]&&(expr==='\\sqrt{\\sqrt{x}}'||expr==='\\frac{1}{\\sqrt{2}}')){
          // Correct outer dimensions alone cannot ensure the longer sign
          // was painted, or that the denominator cleared the fraction bar.
          const upper=h-(expr.startsWith('\\sqrt') ? .4 : 0);
          const reason=JSON.stringify({expr,px,upper,d,paint:ink[i]});
          assert.ok(Math.abs(ink[i].above-upper)<.38+10/px,reason);
          assert.ok(Math.abs(ink[i].below-d)<.25+10/px,reason);
        }
        // TeX lowers the second radical by .972pt for the tail of y.
        // The pair must occupy more height than either root by itself.
        if(expr==='\\sqrt{x}+\\sqrt{y}'){
          const extra=row.height-Math.max(rows[0].height,rows[1].height);
          assert.ok(Math.abs(extra-.972)<.08,message);
          assert.ok(Math.abs(row.height-h-d)<.09,message);
        }else assert.ok(Math.abs(row.height/(h+d)-1)<.05,message);
        assert.ok(row.gaps.length>0&&row.gaps.every(x=>Math.abs(x)<.005));
      });
      assert.ok(Math.abs(rows.at(-2).gaps[0])<.005);
      assert.equal(rows.at(-1).gaps.length,0);
    }
  };
  await measure(q('#paper'));
  const saved=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await saved).path(),'utf8');
  const copy=await p.context().browser().newPage();
  try{await copy.setContent(html);await measure(copy)}finally{await copy.close()}
  assert.equal(await p.evaluate(()=>state.text),source);
});
console.log('Short radical advance, safe descenders, inline neighbors and offline export vs 12 LaTeX boxes OK');
