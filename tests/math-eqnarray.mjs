import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const first=String.raw`$$
\begin{eqnarray}
x&=&a+b\label{one}\\
uv&=&c\nonumber\\
w&=&p+q+r\label{two}
\end{eqnarray}
$$`;
const text=[first,String.raw`$$\begin{eqnarray*}z&=&1\end{eqnarray*}$$`,
  String.raw`$$\begin{align}X&=Y\end{align}$$`,'参见 $\\ref{one}$、$\\eqref{two}$。'].join('\n\n');
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'三列等式.md',text}),text);
  await q('#inline').click();await q('#equation-tags').selectOption('ams');
  await p.evaluate(()=>document.fonts.ready);
  const grids=q('#paper mtable.rm-eqnarray');
  assert.equal(await grids.count(),2);
  assert.deepEqual(await q('#paper math[display=block] mtext').allTextContents(),['(1)','(2)','(3)']);
  assert.deepEqual(await q('#paper [data-equation]').allTextContents(),['1','(2)']);
  const metrics=await grids.first().evaluate(table=>{
    const box=e=>e.getBoundingClientRect(),em=parseFloat(getComputedStyle(table).fontSize);
    return [...table.children].map(row=>{
      const [_,left,rel,right,tag]=row.children;
      const a=box(left.lastElementChild),b=box(rel.firstElementChild),c=box(right.firstElementChild);
      return {left:a.right,relation:b.x+b.width/2,right:c.x,gaps:[(b.x-a.right)/em,(c.x-b.right)/em],
        number:tag.firstElementChild?box(table).right-box(tag.firstElementChild).right:0};
    });
  });
  const why=JSON.stringify(metrics);
  for(const m of metrics){
    for(const key of ['left','relation','right'])assert.ok(Math.abs(m[key]-metrics[0][key])<1,why);
    assert.ok(Math.abs(m.number)<1&&m.gaps.every(n=>Math.abs(n-1)<.06),why);
  }
  await grids.first().locator('mi').first().click();
  assert.equal(await f.inputValue(),first);
  await f.fill(first.replace('uv','\\unknown'));
  await q('.tex-issue').click();
  assert.equal(await f.evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd)),'\\unknown');
  await k.insertText('uv');await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),text);
  const saved=p.waitForEvent('download');await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await saved).path(),'utf8');
  assert.equal(html.match(/class="rm-eqnarray"/g)?.length,2);
  assert.match(html,/data-equation="#rm-eq-two">\(2\)/);
  await p.evaluate(()=>{loadFile({name:'模板.md',text:'$$\n\n$$'});draw(3)});
  await k.type('\\begin{eqna');await k.press('Tab');
  assert.equal(await q('.equation-preview mtable.rm-eqnarray .rm-display-body').count(),6);
  await k.press('Control+z');assert.equal(await f.inputValue(),'$$\n\\begin{eqna\n$$');
});
console.log('Three-column eqnarray rows use aligned relations, independent labels, suppression and starred forms');
