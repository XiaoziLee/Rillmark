import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import {fenceInk} from './helpers/fence-ink.mjs';

// TeX Live 2026, 10pt article and amsmath. \the\wd0,\the\ht0,\the\dp0
// after \setbox0=\hbox{$\textstyle ...$}. An open or closed endpoint
// chooses its own advance. The larger side sets both optical heights.
const rows=[
  ["\\left(\\frac{1}{2},1\\right]",24.5806,8.50005,3.50006],
  ["\\left[0,\\frac{1}{2}\\right)",24.5806,8.50005,3.50006],
  ["\\left(\\frac{a}{b},1\\right]",24.93211,8.50005,3.50006],
  ["\\left[1,\\frac{x}{y}\\right)",27.07361,11.50008,6.50009],
  ["\\left(\\frac{x}{y},0\\right]",27.07361,11.50008,6.50009],
  ["\\left[0,\\frac{x+1}{x-1}\\right)",37.30975,11.50008,6.50009],
  ["\\left(\\frac{x}{y},\\frac{a}{b}\\right]",28.81123,11.50008,6.50009],
  ["\\left[\\frac{1}{3},\\frac{2}{3}\\right)",25.9667,8.50005,3.50006],
  ["\\left(\\frac{1}{2},\\frac{3}{4}\\right]",25.9667,8.50005,3.50006],
  ["\\left[\\frac{a}{b},\\frac{c}{d}\\right)",26.49496,8.50005,3.50006],
  ["\\left[\\frac{1}{2},1\\right]",24.16393,8.50005,3.50006],
  ["\\left(0,\\frac{1}{2}\\right)",24.99727,8.50005,3.50006],
  ["\\left[\\frac{1}{2},\\frac{2}{3}\\right]",25.55003,8.50005,3.50006],
  ["\\left(\\frac{x}{2},\\frac{x}{y}\\right)",30.25832,11.50008,6.50009],
  ["\\left(\\frac{1}{2}\\right]",15.13617,8.50005,3.50006],
  ["\\left[\\frac{x}{y}\\right)",17.62918,11.50008,6.50009],
  ["\\left(-\\frac12,\\frac12\\right]",33.7445,8.50005,3.50006],
  ["\\left[-\\frac12,\\frac12\\right)",33.7445,8.50005,3.50006],
  ["\\left[-1,\\frac12\\right)",32.3584,8.50005,3.50006],
  ["\\left(-\\infty,-\\frac12\\right]",45.1362,8.50005,3.50006],
  ["\\left[\\frac{1}{n},\\infty\\right)",30.5378,8.50005,3.50006],
  ["\\left(\\frac{x}{y},\\infty\\right)",33.32361,11.50008,6.50009],
  ["\\left(-\\infty,\\frac{1}{2}\\right]",37.3584,8.50005,3.50006],
  ["\\left[\\frac{1}{2},+\\infty\\right)",37.3584,8.50005,3.50006],
  ["\\left[\\frac1n,x\\right)",26.25305,8.50005,3.50006],
  ["\\left(a,\\frac{1}{2}\\right]",24.86647,8.50005,3.50006],
  ["\\left(x,\\frac12\\right]",25.29585,8.50005,3.50006],
  ["\\left[-a,\\frac{a}{b}\\right)",32.99579,8.50005,3.50006],
  ["\\left[0,1\\right)",21.11113,7.5,2.5],
  ["\\left(0,1\\right]",21.11113,7.5,2.5],
  ["\\left[a,b\\right)",20.68864,7.5,2.5],
  ["\\left(x,y\\right]",22.08797,7.5,2.5],
  ["\\left[-1,1\\right)",28.88893,7.5,2.5],
  ["\\left(-\\infty,0\\right]",33.88893,7.5,2.5],
  ["\\left[0,+\\infty\\right)",33.88893,7.5,2.5],
  ["\\left(a,b\\right)",21.79976,7.5,2.5]
];

await test(async(p,k,f,q)=>{
  const widths=[];
  await mixedMath(p,q,rows,(actual,ref,why)=>{
    widths.push(Math.abs(actual.width-ref.width));
    assert.ok(widths.at(-1)<.065,why);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(actual.above-ref.above)<.05,why);
      assert.ok(Math.abs(actual.below-ref.below)<.05,why);
    }
    const after=Math.max(0,ref.below-4.7)*actual.unit;
    assert.ok(Math.abs(actual.before-actual.line)<1,why);
    assert.ok(Math.abs(actual.after-actual.line-after)<1,why);
  });
  const order=await q('#paper .rm-text-pair').evaluateAll(pairs=>pairs.map(n=>[
    n.firstElementChild.textContent,n.lastElementChild.textContent,
    n.querySelectorAll('mfrac').length,[...n.children].filter(el=>el.textContent===',').length
  ]));
  assert.equal(order.length,rows.length);
  const ink=await fenceInk(q,'intervals',60,320);
  const offsets=[];
  for(const [i,v] of ink.entries()){
    const [tex,width,,depth]=rows[i],why=JSON.stringify({tex,v});
    const expected=[tex.at(5),tex.at(-1),tex.split('\\frac').length-1,Number(tex.includes(','))];
    assert.deepEqual(order[i],expected,why);
    assert.equal(v.bars.length,2,why);
    const [left,right]=v.bars;
    assert.ok(left[0]>0&&right[1]<width,why);
    if(expected[2]){
      assert.ok(v.top+1<v.rule[0]&&v.rule[0]<v.rule[1]&&v.rule[1]+1<v.bottom,why);
      assert.ok(Number.isFinite(v.top)&&Number.isFinite(v.bottom),why);
    }
    // The '[' outline is much narrower than '('. Using the other
    // endpoint's glyph must fail even if its box has the right width.
    const tall=depth>5;
    for(const [k,[l,r,h,d]] of v.bars.entries()){
      const round='()'.includes(expected[k]);
      const span=round?(tall?3.8:depth<3?2.31:2.61):(tall?2.27:depth<3?1.42:1.92);
      assert.ok(Math.abs(r-l-span)<.42,why);
      offsets.push(Math.abs(h-(depth+5)),Math.abs(d-depth));
      assert.ok(offsets.at(-2)<.2&&offsets.at(-1)<.2,why);
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Interval width and tip errors (pt)',Math.max(...widths),Math.max(...offsets));
});
console.log('Open and closed fractional endpoints preserve their source order and common optical height');
