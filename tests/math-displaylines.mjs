import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const first=String.raw`$$
\displaylines{x+y\\y+z\newline w\cr\frac{1}{q}}\label{line}
$$`;
const doc=first+'\n\n$$a+b$$\n\n见 $\\eqref{line}$。\n\n`\\displaylines{x+y\\\\y+z}`';
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'逐行.md',text}),doc);
  await q('#inline').click();
  const tags=q('#equation-tags');
  await tags.selectOption('all');
  const blocks=q('#paper math[display=block]');
  const rows=blocks.first().locator('mtable mtable > mtr');
  assert.deepEqual(await rows.allTextContents(),['x+y','y+z','w','1q']);
  assert.deepEqual(await blocks.locator('mtext').allTextContents(),['(1)','(2)']);
  assert.equal(await q('[data-equation="#rm-eq-line"]').textContent(),'(1)');
  assert.equal(await q('#paper code').textContent(),'\\displaylines{x+y\\\\y+z}');
  await p.evaluate(()=>document.fonts.ready);
  const geometry=await rows.evaluateAll(rows=>rows.map(row=>{
    const cell=row.firstElementChild,a=cell.firstElementChild.getBoundingClientRect(),b=cell.lastElementChild.getBoundingClientRect();
    return [(a.x+b.right)/2,a.top,b.bottom];
  }));
  const why=JSON.stringify(geometry);
  for(const [i,[center,y]] of geometry.entries()){
    assert.ok(Math.abs(center-geometry[0][0])<1,why);
    if(i)assert.ok(y>=geometry[i-1][2],why);
  }
  await tags.selectOption('ams');assert.equal(await blocks.locator('mtext').count(),0);
  await tags.selectOption('all');
  await rows.first().locator('mi').first().click();
  assert.equal(await f.inputValue(),first);
  await f.fill(first.replace('\\frac','\\bad'));
  await q('.tex-issue').click();
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'\\bad');
  await k.insertText('\\frac');await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),doc);
  const saved=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await saved).path(),'utf8');
  assert.match(html,/data-equation="#rm-eq-line">\(1\)/);
  assert.ok(html.includes('<mfrac>')&&html.includes('(2)'));
  await p.evaluate(()=>{loadFile({name:'模板.md',text:'$$\n\n$$'});draw(3)});
  await k.type('\\displayl');
  await k.press('Tab');
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'x+y');
  assert.equal(await q('.equation-preview mtable mtable mtr').count(),2);
  await k.press('Control+z');
  assert.equal(await f.inputValue(),'$$\n\\displayl\n$$');
});
console.log('Explicit displaylines supports centered rows, a single label, navigation, source editing and HTML');
