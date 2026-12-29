import {test} from './browser.mjs';
import assert from 'node:assert/strict';

// 10pt article + amsmath, amssymb. Height and depth are independent.
// A zero-size MathML space lets the browser expose the TeX baseline.
const samples=[
  ["\\sqrt{a}",8.49092,1.90904],
  ["\\sqrt{b}",9.81036,0.5896],
  ["\\sqrt{c}",8.49092,1.90904],
  ["\\sqrt{d}",9.81036,0.5896],
  ["\\sqrt{e}",8.49092,1.90904],
  ["\\sqrt{g}",7.51869,2.88127],
  ["\\sqrt{h}",9.81036,0.5896],
  ["\\sqrt{i}",9.63577,0.76419],
  ["\\sqrt{k}",9.81036,0.5896],
  ["\\sqrt{l}",9.81036,0.5896],
  ["\\sqrt{m}",8.49092,1.90904],
  ["\\sqrt{n}",8.49092,1.90904],
  ["\\sqrt{o}",8.49092,1.90904],
  ["\\sqrt{p}",7.51869,2.88127],
  ["\\sqrt{q}",7.51869,2.88127],
  ["\\sqrt{r}",8.49092,1.90904],
  ["\\sqrt{s}",8.49092,1.90904],
  ["\\sqrt{t}",9.41354,0.98642],
  ["\\sqrt{u}",8.49092,1.90904],
  ["\\sqrt{v}",8.49092,1.90904],
  ["\\sqrt{w}",8.49092,1.90904],
  ["\\sqrt{x}",8.49092,1.90904],
  ["\\sqrt{y}",7.51869,2.88127],
  ["\\sqrt{z}",8.49092,1.90904],
  ["\\sqrt{2}",9.56036,0.8396],
  ["\\sqrt{\\alpha}",8.49092,1.90904],
  ["\\sqrt{\\pi}",8.49092,1.90904],
  ["\\sqrt{\\theta}",9.81036,0.5896],
  ["\\sqrt[3]{x}",8.49092,1.90904],
  ["\\sqrt[n]{y}",7.51869,2.88127],
  ["\\sqrt{x}+\\sqrt{y}",8.49092,2.88127],
];
const source=samples.map(([expr])=>'$$'+expr+'$$').join('\n\n')+
  '\n\n$$\\frac{\\sqrt{x}}{\\sqrt{y}}$$\n\n$\\sqrt{x}$';
await test(async(p,k,f,q)=>{
  await q('#inline').click();
  await p.evaluate(text=>loadFile({name:'根式.md',text}),source);
  for(const size of [16,24,36,48]){
    const all=await q('#paper math').evaluateAll(async(ms,px)=>{
      const markers=ms.map(m=>{
        // Gecko does not support the two-keyword inline math value.
        // Keep its display root a block: display:inline would report
        // the font line for every radical (8.125 + 2.5pt at 16px).
        m.style.cssText='display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
        const marker=document.createElementNS(m.namespaceURI,'mspace');
        m.append(marker);
        return marker;
      });
      ms[0].getBoundingClientRect();await document.fonts.ready;
      return ms.map((m,i)=>{
        const box=m.getBoundingClientRect(),y=markers[i].getBoundingClientRect().top;
        const pad=parseFloat(getComputedStyle(m.querySelector('.rm-short-root')).paddingTop);
        markers[i].remove();
        return [(y-box.top)/px*10,(box.bottom-y)/px*10,pad];
      });
    },size);
    assert.equal(all.length,samples.length+2);
    samples.forEach(([expr,h,d],i)=>{
      const [above,below,padding]=all[i];
      const message=JSON.stringify({expr,size,h,d,above,below});
      assert.ok(Math.abs(h-above)<.24&&Math.abs(d-below)<.24&&padding>0,message);
    });
    assert.equal(all.at(-2)[2],0,'nested fraction keeps its native clearance');
    const [above,below,padding]=all.at(-1);
    if(process.env.RILLMARK_ENGINE==='firefox')assert.equal(padding,0,'Gecko keeps native inline clearance');
    else assert.ok(Math.abs(above-8.00272)<.2&&Math.abs(below-2.39725)<.2&&padding>0,
      JSON.stringify({size,above,below,padding}));
  }
  assert.equal(await p.evaluate(()=>state.text),source);
});
console.log('Separate TeX height and depth checks for short display and inline roots, native nested clearance');
