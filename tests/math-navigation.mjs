import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  const check=async text=>assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),[text,false]);
  const open=text=>p.evaluate(text=>loadFile({name:'导航.md',text}),text);
  for(const body of ['$$x^2$$','$$\nx^2\n$$','\\[\nx^2\n\\]','~~~ math\nx^2\n~~~']){
    const text='之前🙂\n\n'+body+'\n\n下一句';
    await open(text);await q('#paper msup').click();
    await k.press('ArrowDown');
    assert.equal(await f.inputValue(),'下一句');await check(text);
    await q('#paper msup').click();
    await f.evaluate(el=>el.setSelectionRange(el.value.indexOf('x'),el.value.indexOf('x')));
    await k.press('ArrowUp');assert.equal(await f.inputValue(),'之前🙂');await check(text);
    await q('#paper msup').click();await q('#paper p').last().click();
    assert.equal(await f.inputValue(),'下一句');await check(text);
    await q('#paper msup').click();await q('.equation-done').click();
    assert.equal(await f.count(),0);await check(text);
  }
  const sample='$$\nx^2+\ny^2\n$$';
  await open(sample);await q('#paper msup').first().click();await k.press('ArrowUp');
  assert.equal(await f.count(),1);assert.ok(await f.evaluate(el=>el.selectionStart<el.value.indexOf('y')));
  await k.press('ArrowUp');await q('.equation').waitFor({state:'detached'});await check(sample);
  await q('#paper msup').first().click();await k.press('ArrowDown');
  assert.equal(await f.count(),0);await check(sample);
  await q('#paper msup').first().click();await k.press('Alt+ArrowDown');
  assert.ok(await q('.math-templates').isVisible());
  await k.press('ArrowUp');assert.equal(await f.count(),1);await check(sample);
});
