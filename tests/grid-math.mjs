import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const first='🪐 甲\\|乙 \x60$x$\x60 $x^2$$x^2$丙\\(x^2\\) 尾';
  const heading='表头 $x$$y$ 值';
  const second='前 $\\frac{a}{b}$$\\sqrt{x}$ 后';
  const source=['引言 🪐','','| 序 | '+heading+' |','| --- | --- |','| $x$ | '+first+' |','| 末 | '+second+' |','','末尾'].join('\n');
  const load=(text,inline=true)=>p.evaluate(({text,inline})=>{state.inline=inline;loadFile({name:'grid-math.md',text})},{text,inline});
  const selection=()=>q('.grid-editor input:focus').evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]);
  const verify=async(value,end)=>assert.deepEqual(await selection(),[value,end,end]);
  await load(source);
  assert.equal(await q('table math').count(),8);
  assert.equal(await q('table [data-tex]').count(),0);
  const cell=q('tbody tr').first().locator('td').last();
  const bounds=await cell.locator('math').evaluateAll(nodes=>nodes.map(el=>{
    const {left,right,top,bottom}=el.getBoundingClientRect();return {left,right,top,bottom};
  }));
  assert.equal(bounds.length,3);
  assert.ok(bounds[0].right<=bounds[1].left&&bounds[0].bottom>bounds[1].top);
  // Each adjacent editor target has its own horizontal interval, including
  // header cells and fractions. Intervening text retains its own spacing.
  for(const pair of [q('th math'),cell.locator('math'),q('tbody tr').last().locator('math')]){
    const [a,b]=await pair.evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().toJSON()));
    assert.ok(a.right<b.left&&a.bottom>b.top&&b.bottom>a.top);
  }
  assert.equal(await cell.locator('math').last().evaluate(el=>el.parentElement.localName),'td');
  await cell.locator('msup').nth(1).click();
  const value=first.replace('\\|','|'), end=value.indexOf('$丙');
  await verify(value,end);
  await k.insertText('+1');
  await k.press('Escape');
  const changed=source.replace('$丙','+1$丙');
  assert.equal(await p.evaluate(()=>state.text),changed);
  assert.equal(await cell.locator('msup').count(),3);
  assert.equal(await cell.locator('math').nth(1).textContent(),'x2+1');
  await k.press('Control+z');
  assert.equal(await p.evaluate(()=>state.text),source);
  await k.press('Escape');
  await cell.locator('msup').first().click();
  await verify(value,value.indexOf('$$'));
  await k.press('Tab');
  await verify('末',1);
  await k.press('Shift+Tab');
  await verify(value,value.length);
  await k.press('Escape');
  await cell.locator('msup').last().click();
  await verify(value,value.indexOf('\\)'));
  await k.press('Escape');
  await q('th math').first().click();
  await verify(heading,heading.indexOf('$$'));
  await k.press('Escape');
  await q('td msqrt').click();
  await verify(second,second.indexOf('$ 后'));
  await k.press('Escape');
  assert.equal(await p.evaluate(()=>state.text),source);
  await load(source,false);
  assert.equal(await q('table math').count(),0);
  await cell.click();
  await verify(value,value.length);
  await k.press('Escape');

  // A third adjacent formula keeps its own hit target without changing
  // the MathML that identifies each repeated expression after a zoom.
  const triple='甲 $x$$x$$x$ 乙';
  await load(source.replace(first,()=>triple));
  await p.evaluate(()=>paper.style.setProperty('--document-scale','1.25'));
  const targets=cell.locator('math');
  const rects=await targets.evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().toJSON()));
  assert.equal(rects.length,3);
  assert.ok(rects[0].right<rects[1].left&&rects[1].right<rects[2].left);
  await targets.last().click();
  await verify(triple,triple.lastIndexOf('$'));
  await k.press('Escape');
  await p.evaluate(()=>paper.style.removeProperty('--document-scale'));

  // In a long document the parser returns positions relative to its run.
  const dense='$$\\newcommand{\\sq}[1]{#1^2}$$\n\n'+source.replace('$x^2$丙','$\\sq{x}$丙')+'\n\n正文段落\n\n'.repeat(3000);
  await load(dense);
  assert.equal(await p.evaluate(()=>state.dense),true);
  const macro=value.replace('$x^2$丙','$\\sq{x}$丙');
  await cell.locator('msup').nth(1).click();
  await verify(macro,macro.indexOf('$丙'));
  await k.press('Escape');
  assert.equal(await p.evaluate(text=>state.text===text,dense),true);
});
