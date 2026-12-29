import {test} from './browser.mjs';
import {geckoInk} from './support/math-ink.mjs';
import assert from 'node:assert/strict';

// Numeric reference from default 10pt LaTeX article with amsmath + amssymb.
// Reproduce each row with \setbox0=\hbox{$\displaystyle <expression>$}
// \typeout{\the\wd0,\the\ht0,\the\dp0}. No TeX executable is needed by the
// application or CI. Compare ems, allowing for OpenType and pixel rounding.
const samples=[
  ['x_{1,2}=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}',100.53409,15.89836,6.85951],
  ['\\sum_{k=1}^{n} k^2=\\frac{n(n+1)(2n+1)}{6}',114.959,16.51393,13.02782],
  ['\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}',82.1007,14.15291,9.94456],
  ['A=\\begin{pmatrix}a_{11}&a_{12}\\\\a_{21}&a_{22}\\end{pmatrix}',73.07182,14.5001,9.50012],
  ['f(x)=\\begin{cases}0&x<0\\\\x^2&x\\geq0\\end{cases}',86.30406,17.50014,12.50015],
  ['\\begin{aligned}f(x)&=\\sin^2 x+\\cos^2 x\\\\&=1\\end{aligned}',94.42345,16.15877,11.15877],
  ['\\begin{alignedat}{2}x&=1&z&=a\\\\aa&=b&z&=2\\end{alignedat}',52.61443,16,11],
  ['\\begin{alignedat}{2}x&=1&\\quad z&=a\\\\aa&=b&\\quad z&=2\\end{alignedat}',62.61444,16,11],
  ['\\left(\\frac ab\\right)^2+\\binom{m}k',59.84103,14.5001,9.50012],
  ['\\lim_{x\\to 0^+}\\frac{1-e^{-x}}{x}',59.36186,14.72734,8],
  ['\\lim_{x\\to0}\\frac{\\sin x}{x}=1',58.55266,13.44366,7.17776],
  ['\\lim_{n\\to \\infty}\\left(1+\\frac{1}{n}\\right)^n=e',86.33405,15.0418,9.50012],
  ['\\lim_{x\\to\\infty}x',27.86111,6.94444,7],
  ['\\max_{x\\ge0} f(x)',39.74313,7.5,8.76321],
  ['\\limsup_{n\\to\\infty}x_n',43.43637,6.94444,8.94444],
  ['\\overbrace{a+b+c}^{n=3}=\\underbrace{d+e+f}_{k=3}',91.96027,21.6555,16.67216],
  ['\\displaystyle\\sum_{\\substack{1\\leq i\\leq n\\\\1\\leq j\\leq m}}a_{ij}',41.2912,10.50006,21.4426],
  ['\\sqrt[3]{x}',14.67375,8.49092,1.90904],
  ['\\sqrt[n]{x}',15.67491,8.49092,1.90904],
  ['\\sqrt[3]{x^3}',19.15988,10.03815,.36182],
  ['\\sqrt[3]{1+\\sqrt[4]{\\frac{x}{y}}}',46.58769,18.6098,11.79047],
  ['\\sqrt[n+1]{x+y}',41.70045,8.2826,2.11737],
  ['\\sqrt[12]{z}',17.45161,8.49092,1.90904],
  ['\\sqrt[3]{\\frac{a}{b}}',18.31102,15.44382,8.95639],
  ['\\sqrt[3]{a+b}+\\sqrt[5]{\\frac{1}{2}}',61.00545,16.51328,7.88693],
  ['\\sqrt[n^2]{z}',18.95277,9.18913,1.90904],
  ['\\iint_D f(x,y)\\,\\mathrm{d}x\\,\\mathrm{d}y',75.73534,13.61122,9.11122],
  ['\\left\\langle x,y\\right\\rangle=\\mathbf{u}\\cdot\\mathbf{v}',56.37242,7.5,2.5],
  ['\\begin{vmatrix}a&b&c\\\\x&y&z\\\\m&n&o\\end{vmatrix}',46.53944,20.50018,15.50018],
  ['x_{\\mbox{max}}+x_{\\textnormal{max}}',58.02087,5.83333,1.49998],
  ['\\widetilde{x}',5.71527,7.22223,0],
  ['\\widetilde{xy}',10.97687,7.5,1.94444],
  ['\\widetilde{abc}',13.9051,10.1389,0],
  ['\\widetilde{ABC}',23.44931,11.20366,0],
  ['\\widetilde{a+b+c}',38.34938,11.31479,.83333],
  ['\\widetilde{x+y}',23.199,9.45374,1.94444],
  ['x_{\\mbox{avg}}',21.21532,4.30554,3.44443],
  ['x_{\\textnormal{avg}}',18.17366,4.30554,2.86108],
  ['\\textnormal{if }x>0',33.2152,6.94444,.39098],
  ['\\text{Let }x\\in\\mathbb{R}\\quad\\Longrightarrow\\quad |x|\\ge 0',114.34702,7.5,2.5]
];

await test(async(page,key,field,q)=>{
  const source=samples.map(([expr])=>'$$\n'+expr+'\n$$').join('\n\n');
  await page.evaluate(text=>loadFile({name:'TeX.md',text}),source);
  const ink=await geckoInk(q('#paper'),24);
  const layout=await q('#paper math[display=block]').evaluateAll(async (maths,ink)=>{
    // WebKit ignores the two-keyword display value and would otherwise
    // measure the entire 800px paragraph. Blink needs the math keyword.
    for(const math of maths)math.style.cssText='display:inline;display:inline math;font-size:24px;padding:0;overflow:visible';
    maths[0].getBoundingClientRect();
    await document.fonts.ready;
    return maths.map((math,i)=>{
      const {width,height}=math.getBoundingClientRect();
      const em=parseFloat(getComputedStyle(math).fontSize);
      if(!ink.length)return [width/em,height/em];
      // Gecko returns the prose line (25px at 24px), even when the
      // painted quadratic is over 54px tall. Keep the original advance.
      // Ink omits AMS row struts, root clearance and limit padding.
      // Include those reserves only on the sides where they apply.
      let {above,below}=ink[i];
      const mark=math.appendChild(document.createElementNS(math.namespaceURI,'mspace'));
      const y=mark.getBoundingClientRect().top;
      const reserve=(selector,up,down)=>{
        for(const node of math.querySelectorAll(selector)){
          const box=node.getBoundingClientRect();
          if(up)above=Math.max(above,(y-box.top)*10/em);
          if(down)below=Math.max(below,(box.bottom-y)*10/em);
        }
      };
      reserve(':scope > mtable, :scope > .rm-root-box, :scope > mroot:has(> :is(mi,mn):first-child), munderover',true,true);
      reserve('mover:not([accent=true])',true,false);
      reserve('munder:not([accentunder=true])',false,true);
      mark.remove();
      return [width/em,(above+below)/10];
    });
  },ink);
  assert.equal(layout.length,samples.length);
  if(ink.length){
    assert.equal(ink.length,samples.length);
    const [quadratic]=ink,[,,h,d]=samples[0];
    assert.ok(Math.abs(quadratic.above-h)<.35&&Math.abs(quadratic.below-d)<.31,JSON.stringify(quadratic));
  }
  samples.forEach(([expr,width,above,below],i)=>{
    const [w,h]=layout[i];
    const ratio=[w*10/width,h*10/(above+below)];
    const table=expr.includes('\\begin');
    assert.ok(Math.abs(ratio[0]-1)<(table ? .045 : .09)&&Math.abs(ratio[1]-1)<.085,
      JSON.stringify({expr,ratio}));
  });
  assert.equal(await page.evaluate(()=>state.text),source);
});
console.log('Formula widths and heights vs 10pt LaTeX amsmath reference OK');
