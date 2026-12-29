import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const formula=String.raw`$$
\begin{align}
u&=v \label{u}\\
\intertext{由于 A \& B 已经满足条件，}
w&=x \label{w}\\
\shortintertext{且}
y&=z \label{y}
\end{align}
$$`;
const gather=String.raw`$$\begin{gather}a=b\\
\intertext{所以}
c=d \label{d}\end{gather}$$`;
const doc=[formula,gather,'见 $\\eqref{w}$、$\\eqref{d}$。'].join('\n\n');

await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'行间说明.md',text}),doc);
  await q('#inline').click();await q('#equation-tags').selectOption('ams');
  await p.evaluate(()=>document.fonts.ready);
  const tables=q('#paper math[display="block"] > mtable');
  assert.equal(await tables.count(),2);
  assert.deepEqual(await tables.locator('mtd:last-child mtext').allTextContents(),['(1)','(2)','(3)','(4)','(5)']);
  assert.deepEqual(await tables.locator('.rm-intertext mtext').allTextContents(),['由于 A & B 已经满足条件，','且','所以']);
  assert.deepEqual(await q('#paper [data-equation]').allTextContents(),['(2)','(5)']);
  const metrics=async()=>tables.first().evaluate(table=>{
    const box=e=>e.getBoundingClientRect(),frame=box(table);
    const em=parseFloat(getComputedStyle(table).fontSize);
    const relation=[...table.querySelectorAll('mo')].map(e=>box(e));
    const plain=[...table.querySelectorAll('.rm-intertext mtext')].map(e=>box(e));
    const tags=[...table.querySelectorAll('mtd:last-child mtext')].map(e=>box(e));
    return {
      left:plain.map(b=>b.left-frame.left),
      right:tags.map(b=>frame.right-b.right),
      relations:relation.map(b=>(b.left+b.width/2-frame.left-frame.width/2)/em),
      steps:[1,2].map(i=>(relation[i].top-relation[i-1].top)/em),
      clear:plain.map((b,i)=>[b.top-relation[i].bottom,relation[i+1].top-b.bottom]),
      height:plain[0].height/em,
      width:plain[0].width,available:frame.width,scroll:table.parentNode.scrollWidth-table.parentNode.clientWidth
    };
  });
  const m=await metrics(),msg=JSON.stringify(m);
  assert.ok(m.left.every(x=>Math.abs(x)<1)&&m.right.every(x=>Math.abs(x)<1),msg);
  assert.ok(m.relations.every(x=>Math.abs(x)<.22)&&Math.max(...m.relations)-Math.min(...m.relations)<.01,msg);
  assert.ok(m.clear.flat().every(x=>x>0),msg);
  // A 10pt TeX Live article with mathtools puts the relation baselines
  // 4.4em and 3em apart. Both rows have the same math size and labels.
  assert.ok(Math.abs(m.steps[0]-4.4)<.32&&Math.abs(m.steps[1]-3)<.32,msg);
  // The containing mtd is the hit target in WebKit, the span in Chromium.
  // Click the same visible glyphs in both and require the actual editor.
  const box=await tables.first().locator('.rm-intertext mtext').first().boundingBox();
  await p.mouse.click(box.x+box.width/2,box.y+box.height/2);
  assert.equal(await f.inputValue(),formula);
  await f.fill(formula.replace('w&','\\bad&'));
  await q('.tex-issue').click();
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'\\bad');
  await k.insertText('w');
  assert.equal(await q('.equation-preview .rm-intertext').count(),2);
  await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),doc);
  const saved=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await saved).path(),'utf8');
  assert.ok(html.includes('由于 A &amp; B 已经满足条件，'));
  assert.match(html,/class="rm-intertext rm-short"/);
  assert.match(html,/data-equation="#rm-eq-d">\(5\)/);
  const long=doc.replace('由于 A \\& B 已经满足条件，','由于这些变量已经满足上面的条件，逐项代入并合并同类项可得下式。');
  await p.setViewportSize({width:385,height:760});
  await p.evaluate(text=>loadFile({name:'长说明.md',text}),long);
  const mobile=await metrics(),narrow=JSON.stringify(mobile);
  assert.ok(mobile.height>1.8&&mobile.width<=mobile.available+1&&mobile.scroll<=1,narrow);
  assert.ok(mobile.clear.flat().every(x=>x>0)&&mobile.relations.every(x=>Math.abs(x)<.22),narrow);
  for(const [command,word] of [['intertext','因此'],['shortintertext','且']]){
    const text=formula.replace('\\\\\n\\intertext{由于 A \\& B 已经满足条件，}','\\\\\n');
    await p.evaluate(text=>{loadFile({name:'补全.md',text});draw(text.indexOf('\n\nw')+1)},text);
    const prefix='\\'+command.slice(0,-1);
    await k.type(prefix);
    const option=q('.math-completions [aria-selected=true]');
    assert.ok((await option.textContent()).startsWith('\\'+command));
    await k.press('Tab');
    assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),word);
    assert.equal(await q('.equation-preview .rm-intertext mtext').first().textContent(),word);
    await k.press('Control+z');
    assert.equal(await f.inputValue(),text.replace('\n\nw','\n'+prefix+'\nw'));
    await k.press('Escape');
  }
});
console.log('AMS prose rows preserve relation columns, tags, short skips, diagnostics, undo and styled HTML');
