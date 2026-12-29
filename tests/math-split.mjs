import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';

await test(async(page,key,field,q)=>{
  const block='$$\n\\begin{equation}\n\\begin{split}\nF(x)&=a+b\\\\\n    &=\\frac{c}{d}\n\\end{split}\\label{sum}\n\\end{equation}\n$$';
  const text='参见 $\\eqref{sum}$\n\n'+block+'\n\n$$\\begin{equation}y=1\\end{equation}$$';
  const tags='#paper math[display=block] > mtable > mtr > mtd:last-child > mtext';
  const check=async expected=>assert.deepEqual(await q(tags).allTextContents(),expected);
  await page.evaluate(text=>loadFile({name:'split.md',text}),text);
  await q('#inline').click();await q('#equation-tags').selectOption('ams');
  await check(['(1)','(2)']);
  assert.equal(await q('[data-equation]').textContent(),'(1)');
  const align=async()=>{
    const x=await q('#paper mtable mtable mtr > mtd:last-child > mo:first-child')
      .evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().x));
    assert.equal(x.length,2);
    assert.ok(Math.abs(x[0]-x[1])<1,JSON.stringify(x));
  };
  await align();
  await q('#paper mfrac').click();
  assert.equal(await field.inputValue(),block);
  await field.fill(block.replace('\\frac','\\fracc'));
  await q('.tex-issue').click();
  assert.equal(await field.evaluate(f=>f.value.slice(f.selectionStart,f.selectionEnd)),'\\fracc');
  await key.insertText('\\frac');
  assert.equal(await q('.equation-preview mfrac').count(),1);
  assert.equal(await field.inputValue(),block);
  await key.press('Escape');
  await align();await check(['(1)','(2)']);
  assert.equal(await page.evaluate(()=>state.text),text);
  const saved=page.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await saved).path(),'utf8');
  assert.match(html,/data-equation="#rm-eq-sum">\(1\)/);
  assert.equal(html.match(/<mfrac>/g)?.length,1);
  await page.evaluate(()=>{loadFile({name:'input.md',text:'$$\n\n$$'});draw(3)});
  await key.type('\\begin{spl');
  assert.match(await q('.math-completions [aria-selected=true]').textContent(),/^\\begin\{split\}/);
  await key.press('Tab');
  assert.match(await field.inputValue(),/\\begin\{split\}[\s\S]*\\end\{split\}/);
  await key.press('Control+z');
  assert.equal(await field.inputValue(),'$$\n\\begin{spl\n$$');
  await page.evaluate(()=>{loadFile({name:'inline.md',text:'正文 $x$'});draw(5)});
  await key.type('+\\spl');
  assert.equal(await q('.math-completions').count(),0);
});
console.log('AMS split rows, one equation tag, reference, live correction, display-only completion and export OK');
