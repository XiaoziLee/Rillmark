import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const display=String.raw`$$
x\\[3pt]y\newline z\tag{T}\label{line}
$$`;
const fragment=String.raw`$$a\\b\nonumber$$`;
const doc=['编辑测试',display,fragment,'$$c$$','见 $\\eqref{line}$。','$$\\begin{matrix}a&b\\\\c&d\\end{matrix}$$'].join('\n\n');
await test(async(p,k,f,q)=>{
  const settings=async()=>{
    await k.press('Control+,');
    await q('#preferences input').first().fill('公式');
    await q('#math-settings').waitFor();
  };
  const first=q('#paper math[display=block]').first();
  const breaks=q('#pref-math-breaks');
  const rows=first.locator('mtable mtable > mtr');
  const open=()=>p.evaluate(text=>{loadFile({name:'公式换行.md',text});draw(0,2)},doc);
  await open();
  await f.evaluate(el=>el.setSelectionRange(0,2,'backward'));
  await settings();
  assert.equal(await breaks.getAttribute('aria-pressed'),'false');
  await q('#pref-tags').selectOption('all');
  await q('#pref-inline').click();
  assert.equal(await rows.count(),0);
  await breaks.click();
  assert.deepEqual(await rows.allTextContents(),['x','y','z']);
  assert.deepEqual(await q('#paper math[display=block] mtext').allTextContents(),['(T)','(1)','(2)']);
  assert.equal(await q('#paper [data-equation]').textContent(),'(T)');
  assert.equal(await q('#paper math[display=block]').last().locator('mtable').count(),2);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty,localStorage.getItem('rillmark.math.v1')]),[doc,false,null]);
  await q('#pref-save-math').click();await q('#pref-done').click();
  assert.deepEqual(await f.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]),[0,2,'backward']);
  await rows.nth(1).locator('mi').click();
  assert.equal(await f.inputValue(),display);
  await f.fill(display.replace(' z',' \\bad'));
  await q('.tex-issue').click();
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'\\bad');
  await k.insertText('z');await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),doc);
  const saved=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await saved).path(),'utf8');
  assert.ok(html.includes('--rm-skip:0.30000em')&&html.includes('data-equation="#rm-eq-line">(T)'));
  await settings();await breaks.click();await q('#pref-done').click();
  assert.equal(await rows.count(),0);
  await p.reload();await q('body[data-ready]').waitFor();
  await open();assert.deepEqual(await rows.allTextContents(),['x','y','z']);
  await p.evaluate(()=>localStorage.setItem('rillmark.math.v1','{"inline":true,"tags":"all","breaks":"true"}'));
  await p.reload();await q('body[data-ready]').waitFor();
  await open();assert.equal(await rows.count(),0);
});
console.log('Opt-in display breaks keep shared tags, references, source positions and selection through preferences and HTML');
