import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const row='x&=1&\\quad z&=a\\label{one}\\\\aa&=b&\\quad z&=2';
const body='$$\n\\begin{alignat}{2}'+row+'\\end{alignat}\n$$';
const other='$$\\begin{alignat*}{2}x&=1&y&=2\\end{alignat*}$$';
const reference='参见 $\\eqref{one}$';
const text=[body,other,reference].join('\n\n');
await test(async(page,key,field,q)=>{
  await page.evaluate(text=>loadFile({name:'alignat.md',text}),text);
  await q('#inline').click();
  await q('#equation-tags').selectOption('ams');
  await page.evaluate(()=>document.fonts.ready);
  const tables=q('#paper .rm-alignat');
  assert.equal(await tables.count(),2);
  assert.deepEqual(await tables.locator('mtd:last-child mtext').allTextContents(),['(1)','(2)']);
  assert.equal(await q('[data-equation="#rm-eq-one"]').textContent(),'(1)');
  const metrics=await tables.first().evaluate(table=>{
    const box=e=>e.getBoundingClientRect();
    const [a,b]=[...table.children].map(row=>[...row.querySelectorAll('mo')].map(e=>box(e).left));
    const right=[...table.querySelectorAll('mtd:last-child mtext')].map(e=>box(table).right-box(e).right);
    return {a,b,right};
  });
  assert.equal(metrics.a.length,2);
  assert.ok(metrics.a.every((a,i)=>Math.abs(a-metrics.b[i])<1)&&metrics.right.every(x=>Math.abs(x)<1),
    JSON.stringify(metrics));
  await tables.first().locator('mi').first().click();
  assert.equal(await field.inputValue(),body);
  await field.fill(body.replace('{2}','{1}'));
  assert.equal(await q('.equation-preview math').count(),0);
  await field.fill(body.replace('x&','\\wrong&'));
  await q('.tex-issue').click();
  assert.equal(await field.evaluate(f=>f.value.slice(f.selectionStart,f.selectionEnd)),'\\wrong');
  await key.insertText('x');
  assert.equal(await q('.equation-preview .rm-alignat mtr').count(),2);
  await key.press('Escape');
  assert.equal(await page.evaluate(()=>state.text),text);
  const saved=page.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await saved).path(),'utf8');
  assert.equal(html.match(/class="rm-alignat"/g)?.length,2);
  assert.match(html,/data-equation="#rm-eq-one">\(1\)/);
});
console.log('AMS alignat, alignat*, labels, two relation columns, count validation and source error recovery OK');
