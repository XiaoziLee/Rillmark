import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

// TeX Live 2026, article 10pt + amsmath, \displaystyle f(x)=\begin{cases}…
// Width, height and depth from \setbox0=\hbox{…}. Brace and individual
// row extents in pt from \tracingoutput=1, \showboxdepth=20.
const samples=[
  [String.raw`1&x=0\\\frac{1}{2}&x=1`,82.48878,17.50014,12.50015,30,[14.39995,14.39995]],
  [String.raw`\frac{x}{2}&x>0\\-\frac{x}{2}&x\le0`,90.81519,17.50014,12.50015,30,[14.39995,14.39995]],
  [String.raw`\frac{1}{x}&x>0\\0&x=0\\-\frac{1}{x}&x<0`,91.6485,24.09993,19.09991,42.00043,[14.39995,14.39995,14.39995]],
  [String.raw`\frac{1}{1+x^2}&x\ge0\\0&x<0`,97.06526,17.50014,12.50015,30,[14.39995,14.39995]],
  [String.raw`\frac{1}{1+x}&x\ge0\\0&x<0`,93.16243,17.50014,12.50015,30,[14.39995,14.39995]],
  [String.raw`1&x=0\\\frac{1}{2}&x=1\\\frac{1}{3}&x=2\\\frac{1}{4}&x=3`,83.3221,31.2999,26.2999,54.00055,[14.39995,14.39995,14.39995,14.39995]],
  [String.raw`\frac{1}{y}&x>0\\0&x\le0`,82.8094,17.50014,12.50015,30,[14.88944,14.39995]],
  [String.raw`\frac{x^2}{1+x}&x<0\\\frac{1}{y}&x\ge0`,93.16243,17.50014,12.50015,30,[14.49734,14.88944]],
  [String.raw`\frac12&x=1`,81.09988,11.50008,6.50009,18,[14.39995]],
  [String.raw`\frac{x}{1}&x>0\\\frac{1}{x}&x\le0`,83.03738,17.50014,12.50015,30,[14.39995,14.39995]],
  [String.raw`\dfrac{1}{2}&x>0\\0&x\le0`,84.33598,20.50018,15.50018,36.00037,[20.06903,14.39995]],
  [String.raw`\dfrac{x}{2}&x>0\\0&x\le0`,84.21793,18.66504,13.66504,30,[17.93013,14.39995]],
  [String.raw`\dfrac{1}{x}&x>0\\0&x=0\\-\dfrac{1}{x}&x<0`,92.82904,29.76901,24.769,54.00055,[20.06903,14.39995,20.06903]],
  [String.raw`\dfrac{1}{2}&x=0`,82.9471,14.5001,9.50012,24,[20.06903]],
  [String.raw`\dfrac{1}{2}&x<0\\\dfrac{x}{y}&x\ge0`,85.05124,22.4718,17.4718,36.00037,[20.06903,19.87458]],
  [String.raw`\dfrac{1}{2}&x>0\\\dfrac{1}{2}&x=0\\0&x<0`,84.33598,29.76901,24.769,54.00055,[20.06903,20.06903,14.39995]],
  [String.raw`\dfrac{1}{2}&x>0\\\frac{1}{x}&x=0\\0&x<0`,84.33598,26.93446,21.93446,48.00049,[20.06903,14.39995,14.39995]],
  [String.raw`x&\text{if } x>0\\0&\text{otherwise}`,98.96393,17.50014,12.50015,30,[14.39995,14.39995]],
  [String.raw`\sin x&x<0\\\cos x&x\ge0`,96.87346,17.50014,12.50015,30,[14.39995,14.39995]],
  [String.raw`\sqrt{x}&x\ge0\\0&x<0`,90.15129,17.50014,12.50015,30,[14.39995,14.39995]],
  [String.raw`\sqrt{x+1}&x\ge0\\\sqrt{-x}&x<0`,107.37344,17.50014,12.50015,30,[14.39995,14.39995]],
  [String.raw`0&x<0\\\sqrt{x}&0\le x<1\\\frac{1}{2}&x\ge1`,109.31784,24.09993,19.09991,42.00043,[14.39995,14.39995,14.39995]],
  [String.raw`\sqrt{x^2+1}&x\ge0\\0&x<0`,111.85957,17.50014,12.50015,30,[14.39995,14.39995]],
];
const formulas=samples.map(([body])=>'$$f(x)=\\begin{cases}'+body+'\\end{cases}$$');
const text=formulas.join('\n\n');
await test(async(p,k,f,q)=>{
  const open=text=>p.evaluate(text=>loadFile({name:'分段函数.md',text}),text);
  await open(text);
  async function verify(root,examples=samples){
    for(const px of [16,24,32,48]){
      const boxes=await root.locator('math[display=block]').evaluateAll(async(ms,px)=>{
        const nodes=ms.map(m=>{
          m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
          const base=m.appendChild(document.createElementNS(m.namespaceURI,'mspace'));
          return {m,base,grid:m.querySelector('.rm-mixed-cases > mtable'),
            sign:m.querySelector('.rm-mixed-cases > mpadded > mo')};
        });
        ms[0].getBoundingClientRect();await document.fonts.ready;
        const rect=n=>n.getBoundingClientRect();
        return nodes.map(({m,base,grid,sign})=>{
          const box=rect(m),y=rect(base).top;
          base.remove();
          return [box.width,y-box.top,box.bottom-y,rect(sign).height,box.right-rect(grid).right,
            ...[...grid.children].map(r=>rect(r).height)].map(x=>x*10/px);
        });
      },px);
      assert.equal(boxes.length,examples.length);
      examples.forEach(([body,w,h,d,span,rows],i)=>{
        const [width,top,bottom,brace,gap,...heights]=boxes[i];
        const why=JSON.stringify({px,body,box:boxes[i]});
        assert.ok(Math.abs(width-w)<.13&&Math.abs(top-h)<.14&&Math.abs(bottom-d)<.14,why);
        assert.ok(Math.abs(brace-span)<.55&&Math.abs(gap-1.2)<.035,why);
        assert.equal(heights.length,rows.length,why);
        heights.forEach((v,j)=>assert.ok(Math.abs(v-rows[j])<.05,why));
      });
    }
  }
  await verify(q('#paper'));
  const saved=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const copy=await p.context().browser().newPage();
  try{await copy.setContent(await readFile(await (await saved).path(),'utf8'));await verify(copy)}
  finally{await copy.close()}
  assert.equal(await p.evaluate(()=>serialized()),text);
  await open(formulas[0]);
  await q('#paper mfrac').click();
  await f.fill(formulas[1]);
  await verify(q('.equation-preview'),[samples[1]]);
  assert.equal(await p.evaluate(()=>serialized()),formulas[1]);
  await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),formulas[0]);
});
console.log('Mixed AMS cases match TeX row by row, through editing, undo and HTML export at four sizes');
