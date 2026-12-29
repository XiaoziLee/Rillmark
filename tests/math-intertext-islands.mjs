import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const formula=String.raw`$$
\begin{align}
u&=v\label{u}\\
\intertext{由于 $x^2>0$，对等式两侧同时求平方根，可以得到 $\sqrt{x+1}=\frac{a+b}{c}$。}
w&=z\label{w}\\
\shortintertext{$a_{i+1}$ 与 $\alpha$}
v&=x
\end{align}
$$`;
const text=formula+'\n\n再见 $\\eqref{w}$。';
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'行间混排.md',text}),text);
  await q('#inline').click();await q('#equation-tags').selectOption('ams');
  const table=q('#paper math[display=block]>mtable');
  const prose=table.locator('.rm-intertext');
  assert.equal(await prose.locator('span > math[display=inline]').count(),4);
  assert.equal(await prose.locator('msqrt').count(),1);
  assert.equal(await prose.locator('mfrac').count(),1);
  assert.deepEqual(await table.locator('mtd:last-child mtext').allTextContents(),['(1)','(2)','(3)']);
  assert.equal(await q('[data-equation="#rm-eq-w"]').textContent(),'(2)');
  await p.evaluate(()=>document.fonts.ready);
  for(const width of [1040,385]){
    await p.setViewportSize({width,height:780});
    const metrics=await table.evaluate(table=>{
      const box=n=>n.getBoundingClientRect(),frame=box(table);
      const [a,first,b,second,c]=table.children;
      const rel=[a,b,c].map(row=>box(row.querySelector('mo')));
      const where=[first,second].flatMap((row,i)=>[...row.querySelectorAll('span > math')].map(e=>{
        const r=box(e);
        return [r.left-frame.left,frame.right-r.right,r.top-rel[i].bottom,rel[i+1].top-r.bottom,r.height];
      }));
      return {where,x:rel.map(b=>b.x),scroll:table.parentElement.scrollWidth-table.parentElement.clientWidth};
    });
    const message=JSON.stringify(metrics);
    assert.ok(metrics.where.every(([left,right,a,b,h])=>left>=-1&&right>=-1&&a>0&&b>0&&h>4),message);
    assert.ok(Math.max(...metrics.x)-Math.min(...metrics.x)<1&&metrics.scroll<=1,message);
  }
  const box=await prose.locator('msqrt').boundingBox();
  await p.mouse.click(box.x+box.width/2,box.y+box.height/2);
  assert.equal(await f.inputValue(),formula);
  await f.fill(formula.replace('\\sqrt','\\wrong'));
  await q('.tex-issue').click();
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'\\wrong');
  await k.insertText('\\sqrt');
  assert.equal(await q('.equation-preview .rm-intertext msqrt').count(),1);
  await k.press('Escape');
  await p.setViewportSize({width:1040,height:780});
  for(const format of ['html','plain']){
    const saved=p.waitForEvent('download');
    await q('#export').click();await q('#export-'+format).click();
    const html=await readFile(await (await saved).path(),'utf8');
    const parsed=await p.evaluate(html=>{
      const doc=new DOMParser().parseFromString(html,'text/html');
      return [...doc.querySelectorAll('.rm-intertext span > math')].map(e=>e.namespaceURI);
    },html);
    assert.deepEqual(parsed,Array(4).fill('http://www.w3.org/1998/Math/MathML'));
  }
  assert.equal(await p.evaluate(()=>serialized()),text);
});
console.log('Inline MathML in AMS prose wraps without overlapping relation columns, stealing a number or changing TeX');
