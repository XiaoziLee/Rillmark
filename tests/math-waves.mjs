import {test} from './browser.mjs';
import assert from 'node:assert/strict';

// Widths of the five Computer Modern wide tilde glyphs in em. The reference
// DVI was produced with \documentclass[10pt]{article} and amsmath. Measure
// the first SVG <use> bounds after dvisvgm --no-fonts, divided by 9.96264.
const probes=[
  ['x',.555],['xy',.999],['abc',.999],['AB',1.444],['x+y',1.888],
  ['a+b+c',2.332],['a+b+c+d+e+f',2.332]
];
await test(async(page,k,f,q)=>{
  const source=probes.map(([x])=>'$$\\widetilde{'+x+'}$$').join('\n\n');
  await page.evaluate(text=>loadFile({name:'waves.md',text}),source);
  for(const size of [17,24,36]){
    const measured=await q('#paper mover > .rm-wave > mtext').evaluateAll(async (strokes,size)=>{
      for(const stroke of strokes)stroke.closest('math').style.fontSize=size+'px';
      strokes[0].getBoundingClientRect();
      await document.fonts.ready;
      return strokes.map(stroke=>{
        const mark=stroke.getBoundingClientRect();
        const body=stroke.parentElement.previousElementSibling.getBoundingClientRect();
        return {width:mark.width/size,offset:mark.left+mark.right-body.left-body.right,
          gap:body.top-mark.bottom};
      });
    },size);
    assert.equal(measured.length,probes.length);
    for(const [i,{width,offset,gap}] of measured.entries()){
      const [name,expected]=probes[i];
      assert.ok(Math.abs(width-expected)<.005&&Math.abs(offset)<1&&gap>=0,
        JSON.stringify({name,size,width,offset,gap}));
    }
  }
  assert.equal(await page.evaluate(()=>state.text),source);
});
console.log('Five optical widths for centered wide tildes from one letter to six terms OK');
