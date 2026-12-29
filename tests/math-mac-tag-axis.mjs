import {test} from './browser.mjs';
import assert from 'node:assert/strict';

// A table cell's midpoint is not the TeX baseline of a high numerator.
// Two empty MathML spaces expose those baselines without measuring ink
// or imposing a fixed pixel offset on a zoomed equation.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const formulas=[
    String.raw`x_{1,2}=\frac{-b\pm\sqrt{b^2-4ac}}{2a}`,
    String.raw`F=\frac{\sum_{i=1}^{n} x_i}{\sqrt{X}}`,
    String.raw`p=\frac{2}{\sqrt{x^2+1}}\tag{峰}`,
    String.raw`v=\begin{pmatrix} x_2-x_1 \\ y_2-y_1\end{pmatrix}`,
    String.raw`\begin{align}x&=\frac{\sqrt{1+y^2}}{2}\\y&=\frac{a}{\sum_{i=1}^{n} i}\end{align}`
  ];
  const source=formulas.map(t=>'$$\n'+t+'\n$$').join('\n\n');
  const measure=async()=>{
    const rows=await p.evaluate(async()=>{
      await document.fonts.ready;
      const result=[];
      const rect=el=>el.getBoundingClientRect();
      for(const row of paper.querySelectorAll('math[display=block] > mtable > mtr')){
        const tag=row.lastElementChild;
        if(!tag.querySelector(':scope > mtext'))continue;
        const cells=[...row.children].filter(el=>el.classList.contains('rm-display-body'));
        const points=[...cells,tag].map(el=>{
          const point=document.createElementNS(el.namespaceURI,'mspace');
          el.append(point);return point;
        });
        const values=points.map(el=>rect(el).top);
        result.push({label:tag.textContent,values,delta:Math.max(...values)-Math.min(...values),
          gap:rect(tag.firstElementChild).left-rect(cells.at(-1)).right,
          overflow:scrollPane.scrollWidth-scrollPane.clientWidth});
        points.forEach(el=>el.remove());
      }
      return result;
    });
    assert.equal(rows.length,6);
    for(const row of rows)assert.ok(row.delta<.65&&row.gap>=0&&row.overflow<=1,JSON.stringify(row));
  };
  for(const [width,zoom] of [[820,1],[496,.9],[1060,1.25]]){
    await p.setViewportSize({width,height:810});
    await p.evaluate(({source,zoom})=>{
      loadFile({name:'标号.md',text:source});
      paper.style.setProperty('--document-scale',zoom);
    },{source,zoom});
    await measure();
    await q('#paper mfrac').first().click();
    await measure();
    await k.press('Meta+a');
    await k.insertText('a=2');await measure();
    await k.press('Meta+z');await k.press('Escape');await measure();
    assert.ok(await p.evaluate(source=>!dirty&&serialized()===source,source));
  }
});
console.log('Mac equation tags share the TeX baseline in tall fractions, matrices, multi-line alignments and live previews');
