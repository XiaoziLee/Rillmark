import {test,browserType} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article, amsmath. Each row is symbol, width,
// height and depth in pt, followed by italic skew in 1/1000 em.
// Use \setbox0=\hbox{$\displaystyle\bar{v}$}, measure wd/ht/dp,
// and compare glyph origins in dvisvgm --no-fonts. The bar glyph
// advances 0.5em and its stroke occupies [0.069, 0.430] em.
const samples=[
  ["a",5.28589,5.67776,0,0],
  ["b",4.29166,8.31667,0,0],
  ["c",4.32756,5.67776,0,56],
  ["d",5.20486,8.31667,0,167],
  ["e",4.65627,5.67776,0,56],
  ["f",5.97226,8.31667,1.94444,167],
  ["g",5.12846,5.67776,1.94444,28],
  ["h",5.76158,8.31667,0,-28],
  ["i",3.44513,7.96747,0,0],
  ["j",4.69049,7.96747,1.94444,0],
  ["k",5.52084,8.31667,0,0],
  ["l",3.18057,8.31667,0,83],
  ["m",8.78014,5.67776,0,0],
  ["n",6.00235,5.67776,0,0],
  ["o",4.84723,5.67776,0,56],
  ["p",5.03125,5.67776,1.94444,83],
  ["q",4.8229,5.67776,1.94444,83],
  ["r",4.78937,5.67776,0,56],
  ["s",4.6875,5.67776,0,56],
  ["t",3.61111,7.52301,0,83],
  ["u",5.72458,5.67776,0,28],
  ["v",5.20601,5.67776,0,28],
  ["w",7.42825,5.67776,0,83],
  ["x",5.71527,5.67776,0,28],
  ["y",5.2616,5.67776,1.94444,56],
  ["z",5.0903,5.67776,0,56],
  ["A",7.50002,8.20554,0,139],
  ["B",8.0868,8.20554,0,83],
  ["C",7.86249,8.20554,0,83],
  ["D",8.55695,8.20554,0,56],
  ["E",7.95831,8.20554,0,83],
  ["F",7.81946,8.20554,0,83],
  ["G",7.86249,8.20554,0,83],
  ["H",9.12497,8.20554,0,56],
  ["I",5.18054,8.20554,0,111],
  ["J",6.50694,8.20554,0,167],
  ["K",9.20833,8.20554,0,56],
  ["L",6.80557,8.20554,0,28],
  ["M",10.79166,8.20554,0,83],
  ["N",9.12497,8.20554,0,83],
  ["O",7.90555,8.20554,0,83],
  ["P",7.80904,8.20554,0,83],
  ["Q",7.90555,8.20554,1.94444,83],
  ["R",7.67015,8.20554,0,83],
  ["S",6.70831,8.20554,0,83],
  ["T",7.23265,8.20554,0,83],
  ["U",7.91803,8.20554,0,28],
  ["V",8.05556,8.20554,0,0],
  ["W",10.83334,8.20554,0,0],
  ["X",9.06943,8.20554,0,83],
  ["Y",8.02779,8.20554,0,0],
  ["Z",7.54167,8.20554,0,83],
  ["0",5.00002,7.81667,0,0],
  ["1",5.00002,7.81667,0,0],
  ["2",5.00002,7.81667,0,0],
  ["3",5.00002,7.81667,0,0],
  ["4",5.00002,7.81667,0,0],
  ["5",5.00002,7.81667,0,0],
  ["6",5.00002,7.81667,0,0],
  ["7",5.00002,7.81667,0,0],
  ["8",5.00002,7.81667,0,0],
  ["9",5.00002,7.81667,0,0],
  ["\\alpha",6.43404,5.67776,0,28],
  ["\\beta",6.18402,8.31667,1.94444,83],
  ["\\gamma",5.73285,5.67776,1.94444,0],
  ["\\delta",4.8229,8.31667,0,56],
  ["\\epsilon",4.05904,5.67776,0,56],
  ["\\zeta",5.11285,8.31667,1.94444,83],
  ["\\eta",5.32408,5.67776,1.94444,56],
  ["\\theta",4.97223,8.31667,0,83],
  ["\\iota",3.53937,5.67776,0,56],
  ["\\kappa",5.76158,5.67776,0,0],
  ["\\lambda",5.83336,8.31667,0,0],
  ["\\mu",6.02548,5.67776,1.94444,28],
  ["\\nu",5.57639,5.67776,0,28],
  ["\\xi",4.83508,8.31667,1.94444,111],
  ["\\pi",6.05905,5.67776,0,0],
  ["\\rho",5.17015,5.67776,1.94444,83],
  ["\\sigma",6.0729,5.67776,0,0],
  ["\\tau",5.50348,5.67776,0,28],
  ["\\upsilon",5.76158,5.67776,0,28],
  ["\\phi",5.95834,8.31667,1.94444,83],
  ["\\chi",6.25691,5.67776,1.94444,56],
  ["\\psi",6.8727,8.31667,1.94444,111],
  ["\\omega",6.58331,5.67776,0,0],
];
const text=samples.map(([c])=>'$$\\bar{'+c+'}$$').join('\n\n');

await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'平均值.md',text}),text);
  const webkit=browserType.name()==='webkit';
  const measure=async target=>{
    const equations=target.locator('math');
    assert.equal(await equations.count(),samples.length);
    assert.equal(await target.locator('.rm-macron > mo').count(),samples.length);
    if(!webkit)return;
    for(const size of [16,24,36,48]){
      const rows=await equations.evaluateAll(async(ms,px)=>{
        for(const m of ms){
          m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
          m.append(document.createElementNS(m.namespaceURI,'mspace'));
        }
        ms[0].getBoundingClientRect();await document.fonts.ready;
        return ms.map(m=>{
          const box=m.getBoundingClientRect(),y=m.lastElementChild.getBoundingClientRect().top;
          const bar=m.querySelector('.rm-macron > mtext'),mark=bar.getBoundingClientRect();
          const css=getComputedStyle(bar);
          m.lastElementChild.remove();
          return [box.width,y-box.top,box.bottom-y,mark.width,box.top-mark.top,
            (mark.left+mark.right-box.left-box.right)/2,parseFloat(css.borderTopWidth)].map(x=>x*10/px);
        });
      },size);
      rows.forEach(([w,h,d,stroke,top,dx,border],i)=>{
        const [c,width,height,depth,skew]=samples[i];
        const message=JSON.stringify({size,c,width,height,depth,w,h,d,stroke,top,dx,border});
        assert.ok(Math.abs(w-width)<.25&&Math.abs(h-height)<.25&&Math.abs(d-depth)<.25,message);
        assert.ok(Math.abs(stroke-3.61)<.03&&Math.abs(top-.22)<.04&&border>0,message);
        assert.ok(Math.abs(dx-skew/100)<.07,message);
      });
      const v=rows[samples.findIndex(([symbol])=>symbol==='v')];
      console.log('WebKit bar v '+size+'px width '+v[0].toFixed(3)+'pt height '+v[1].toFixed(3)+'pt');
    }
  };
  await measure(q('#paper'));
  const download=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await download).path(),'utf8');
  const copy=await p.context().browser().newPage();
  try{
    await copy.setContent(html);
    await copy.emulateMedia({media:'print'});
    await measure(copy);
  }finally{await copy.close()}
  assert.equal(await p.evaluate(()=>state.text),text);
});
console.log('Short bars on 85 symbols retain their MathML operators and TeX spacing in WebKit and styled HTML');

// The same TeX italic correction must be present under a full-width
// line. The bar glyph's own advance must not set a minimum for i or l.
if(browserType.name()==='webkit')await test(async(p,k,f,q)=>{
  const text=samples.map(([c])=>'$\\overline{'+c+'}$ $\\underline{'+c+'}$').join(' ');
  await p.evaluate(text=>{state.inline=true;loadFile({name:'记号.md',text})},text);
  for(const size of [16,24,36,48]){
    const rows=await q('#paper math').evaluateAll(async(ms,px)=>{
      for(const m of ms)m.style.fontSize=px+'px';
      ms[0].getBoundingClientRect();await document.fonts.ready;
      return ms.map(m=>m.getBoundingClientRect().width*10/px);
    },size);
    assert.equal(rows.length,2*samples.length);
    const errors=rows.map((width,i)=>Math.abs(width-samples[Math.floor(i/2)][1]));
    const worst=errors.indexOf(Math.max(...errors));
    assert.ok(errors[worst]<.25,JSON.stringify({size,symbol:samples[Math.floor(worst/2)],width:rows[worst]}));
    console.log(size+'px: 170 rules, maximum width error '+errors[worst].toFixed(3)+'pt');
  }
});
