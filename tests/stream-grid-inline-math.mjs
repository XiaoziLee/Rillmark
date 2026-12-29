import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {saved,setup,source} from './helpers/long-rows.mjs';

await test(async(p,k,f,q)=>{
  const text='\ufeff'+source.replace('v17 | t17','左\\|🌙x^2尾 | 甲\\|乙');
  await setup(p,text);
  const input=q('.table-fragment input:focus');
  const span=()=>input.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]);
  await p.evaluate(()=>{
    atData(17);
    active.fragmentCell.input.setSelectionRange(4,7,'backward');
    composing=true;
    executeEditorCommand('inlineMath');
    composing=false;
  });
  assert.deepEqual(await span(),['左|🌙x^2尾',4,7]);
  await p.evaluate(()=>executeEditorCommand('inlineMath'));
  assert.deepEqual(await span(),['左|🌙$x^2$尾',5,8]);
  assert.equal(await q('#inline').getAttribute('aria-pressed'),'true');
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty);
  await k.press('Control+y');
  await p.waitForFunction(()=>dirty);
  await k.press('Escape');
  await p.waitForFunction(()=>paper.querySelector('td math msup'));
  await saved(p,q,text.replace('x^2','$x^2$'));
});

await test(async(p,k,f,q)=>{
  await setup(p,source.slice(0,320000).trimEnd());
  assert.ok(await p.evaluate(()=>state.dense));
  await p.evaluate(()=>atData(12));
  const input=q('.table-fragment input:focus');
  const initial=await p.evaluate(()=>state.text);
  await input.evaluate(el=>el.setSelectionRange(3,3));
  await k.press('Shift+F10');
  await q('.grid-menu').getByText('插入行内公式',{exact:true}).click();
  assert.deepEqual(await input.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),['v12$x^2$',4,7]);
  await k.insertText('a|b');
  assert.equal(await input.inputValue(),'v12$a|b$');
  assert.ok(await p.evaluate(value=>state.text===value,initial.replace('v12 |','v12$a\\|b$ |')));
  await k.press('Escape');
  await p.waitForFunction(()=>paper.querySelector('td math'));
  assert.equal(await q('td math').first().evaluate(el=>el.closest('tr').cells.length),3);
  await k.press('Control+z');
  await p.waitForFunction(()=>state.text.includes('v12$x^2$'));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty);
  assert.ok(await p.evaluate(before=>state.text===before,initial));
});
console.log('Fragment cell inline math uses the decoded selection, grid escaping and document undo');
