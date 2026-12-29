import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {setup,rectangle,saved,source} from './helpers/long-rows.mjs';

await test(async(p,k,f,q)=>{
  await setup(p);
  await rectangle(p,k,1021);
  await k.press('Shift+ArrowRight');
  assert.equal(await q('#paper [aria-selected=true]').count(),4);
  await k.press('Delete');
  assert.ok(await p.evaluate(()=>dirty&&state.text.includes('| r1021 |  |  |')&&
    state.text.includes('| r1022 |  |  |')),'clear only the four selected cells');
  assert.equal(await q('.table-fragment input:focus').inputValue(),'');
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size&&state.text.includes('v1021'));
  await k.press('Control+y');
  await p.waitForFunction(()=>dirty&&state.text.includes('| r1022 |  |  |'));
  await saved(p,q,source.replace('v1021 | t1021',' | ').replace('v1022 | t1022',' | '));
});
await test(async(p,k,f,q)=>{
  const text='\ufeff'+source.slice(0,5000*64);
  await setup(p,text);
  for(const key of ['Backspace','button']){
    await rectangle(p,k,62,true);
    if(key==='button')await q('#stream-grid-hint').getByText('清空内容').click();
    else await k.press(key);
    const expected=text.replace('v61 |',' |').replace('v62 |',' |');
    assert.ok(await p.evaluate(expected=>serialized()===expected,expected));
    await k.press('Control+z');
    assert.ok(await p.evaluate(text=>!dirty&&serialized()===text,text));
  }
  await rectangle(p,k,null);
  await k.press('Backspace');
  assert.ok(await p.evaluate(text=>!dirty&&serialized()===text,text));
  assert.match(await q('#toast').textContent(),/表头/);
});
