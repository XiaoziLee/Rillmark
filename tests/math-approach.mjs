import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath and amssymb.
// \setbox0=\hbox{$\displaystyle ...$} then \the\wd0, \the\ht0, \the\dp0.
const samples=[
  ["\\lim_{x\\to0}\\frac{\\sin x}{x}=1",58.55266,13.44366,7.17776],
  ["\\lim_{x\\to0}",16.4931,6.94444,7.17776],
  ["\\lim_{x\\to0}x",23.875,6.94444,7.17776],
  ["\\lim_{x\\to1}x",23.875,6.94444,7.17776],
  ["\\lim_{x\\to\\infty}x",27.86111,6.94444,7],
  ["\\lim_{x\\to\\infty}",20.47922,6.94444,7],
  ["\\lim_{n\\to\\infty}a_n",33.28366,6.94444,7],
  ["\\lim_{n\\to\\infty}\\frac 1n=0",49.29002,13.20952,7],
  ["\\lim_{x\\to0}\\frac1x",26.275,13.20952,7.17776],
  ["\\lim_{x\\to 0^+}\\frac{1-e^{-x}}{x}",59.36186,14.72734,8],
  ["\\lim_{x\\to 0^+}x",29.51398,6.94444,8],
  ["\\lim_{x\\to 0^-}x",29.79173,6.94444,8],
  ["\\lim_{x\\to -\\infty}x",34.11113,6.94444,7.83334],
  ["\\lim_{x\\to+\\infty}x",34.00003,6.94444,7.83334],
  ["\\lim_{x\\to a}x",24.22652,6.94444,7],
  ["\\lim_{x\\to b}x",23.40553,6.94444,7.52776],
  ["\\lim_{x\\to 0^+}",22.13208,6.94444,8],
  ["\\lim_{x\\to 0^-}",22.40984,6.94444,8],
  ["\\lim_{x\\to 1^+}x",29.51398,6.94444,8],
  ["\\lim_{x\\to 2^-}x",29.79173,6.94444,8],
  ["\\lim_{x\\to a^-}x",30.14325,6.94444,8],
  ["\\lim_{x\\to 0^{++}}x",34.65295,6.94444,8],
];
const source=samples.map(([s])=>'$$'+s+'$$').join('\n\n');
await test(async (page,k,f,q)=>{
  await page.evaluate(text=>loadFile({name:'排版.md',text}),source);
  const measure=async target=>{
    for(const size of [16,24,36,48]){
      const readings=await target.locator('math').evaluateAll(async(ms,px)=>{
        for(const m of ms){
          m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
          m.append(document.createElementNS(m.namespaceURI,'mspace'));
        }
        ms[0].getBoundingClientRect();
        await document.fonts.ready;
        const rect=e=>e.getBoundingClientRect();
        return ms.map(m=>{
          const box=rect(m),y=rect(m.lastElementChild).top;
          m.lastElementChild.remove();
          const pt=v=>v/px*10;
          const width=pt(box.width),above=pt(y-box.top),below=pt(box.bottom-y);
          const row=m.querySelector('munder > mrow:last-child');
          const mark=row.querySelector('mpadded');
          if(!mark)return {standard:true};
          // A zero-width mspace sits on its parent's baseline, unlike
          // Gecko's text bounds which include the full font line.
          const marker=document.createElementNS(m.namespaceURI,'mspace');
          row.append(marker);
          const baseline=pt(rect(marker).top-y);
          marker.remove();
          const shift=pt(rect(row).left+rect(row).width/2-rect(row.previousElementSibling).left-rect(row.previousElementSibling).width/2);
          const suffix=pt(rect(mark).width);
          const sign=mark.querySelector('msup > mpadded > mo');
          const center=sign?pt((rect(sign).top+rect(sign).bottom)/2-y):null;
          return {width,above,below,baseline,shift,goal:mark.textContent,suffix,center};
        });
      },size);
      assert.equal(readings.length,samples.length);
      readings.forEach((row,i)=>{
        const [expr,w,h,d]=samples[i];
        const message=JSON.stringify({size,expr,w,h,d,row});
        const gecko=process.env.RILLMARK_ENGINE==='firefox';
        const sided=expr.match(/\\to\s*(\d)\^([+-])/);
        if(sided){
          const [,digit,side]=sided;
          assert.equal(row.goal,'→'+digit+(side==='+'?'+':'−'),message);
          assert.ok(Math.abs(row.baseline-7)<(gecko ? .2 : .04)&&Math.abs(row.shift)<.03,message);
          // At 10 pt TeX centers the 5 pt sign 2 + 1.25 pt above the
          // script baseline. WebKit rounds glyph boxes to whole pixels.
          assert.ok(Math.abs(row.center-3.75)<.75,message);
          if(i!==9)assert.ok(Math.abs(row.width-w)<.12,message);
          if(!gecko)assert.ok(Math.abs(row.below-d)<.05,message);
          return;
        }
        if(i>=9)return assert.equal(row.standard,true,message);
        const expected=i>=4&&i<=7?6:6.17776;
        assert.match(row.goal, /^→[01∞]$/,message);
        assert.ok(Math.abs(row.shift)<.03&&Math.abs(row.baseline-expected)<(gecko ? .2 : .04),message);
        // Compare the suffix separately from the preceding variable:
        // Gecko uses cmmi7 metrics for x; other engines scale cmmi10.
        const label=expected===6 ? 20.47922 : 16.4931;
        assert.ok(Math.abs(row.suffix-(label-(gecko ? 4.535 : 4.32)))<.06,message);
        if(i>=1&&i<=5)assert.ok(Math.abs(row.width-w)<.09,message);
        // A following fraction can change the top and total width, but
        // the lower edge is set by the limit in all nine expressions.
        if(!gecko)assert.ok(Math.abs(row.below-d)<.05,message);
        if(!gecko&&i===0)assert.ok(Math.abs(row.width-w)<.09&&Math.abs(row.above-h)<.2,message);
      });
    }
  };
  await measure(q('#paper'));
  const download=page.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await download).path(),'utf8');
  const copy=await page.context().browser().newPage();
  try{await copy.setContent(html);await measure(copy);}finally{await copy.close();}
  assert.equal(await page.evaluate(()=>state.text),source);
});
console.log('Signed, ordinary and infinite limits use TeX baselines in the editor and styled offline exports');
