import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {setup,rectangle,saved,source,row} from './helpers/long-rows.mjs';

await test(async(p,k,f,q)=>{
  await setup(p);
  await p.evaluate(()=>atData(3));
  await q('.table-fragment input:focus').fill('先前修改');
  // Select only the middle column. The confirmation must explicitly
  // identify all three columns before acting on both physical rows.
  await rectangle(p,k,1021);
  assert.ok(await p.evaluate(()=>flow.store.pieces.length>1));
  await k.press('Control+Shift+Backspace');
  const box=q('#stream-row-confirm');
  assert.equal(await box.count(),1,'the rectangle needs a row deletion action');
  assert.match(await box.innerText(),/2 行.*3 列/);
  await k.press('Escape');
  assert.equal(await q('#stream-grid-selection:focus').count(),1);
  assert.ok(await p.evaluate(()=>state.text.includes('r1021')&&state.text.includes('r1022')));
  await p.evaluate(()=>executeEditorCommand('delete-context'));
  assert.equal(await box.count(),1,'native menu shortcuts should ask for the same confirmation');
  await box.getByText('取消').click();
  await q('#stream-grid-hint').getByText('删除所选行…').click();
  await box.getByText('确认删除').click();
  await p.waitForFunction(()=>!state.text.includes('| r1021 |')&&!state.text.includes('| r1022 |'));
  assert.equal(await q('.table-fragment input:focus').inputValue(),'v1023');
  await k.press('Control+z');
  await p.waitForFunction(()=>state.text.includes('| r1021 |')&&state.text.includes('| r1022 |'));
  assert.ok(await p.evaluate(()=>dirty&&state.text.includes('先前修改')));
  await k.press('Control+y');
  await p.waitForFunction(()=>!state.text.includes('| r1021 |')&&!state.text.includes('| r1022 |'));
  await saved(p,q,source.replace('v3 |','先前修改 |').replace(row(1021)+row(1022),''));
});

await test(async(p,k,f,q)=>{
  await setup(p);
  await p.evaluate(()=>flow.jump({page:flow.store.total-1,offset:0},undefined,false));
  await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending'));
  await rectangle(p,k,34999,true);
  await k.press('Control+Shift+Backspace');
  await q('#stream-row-confirm').getByText('确认删除').click();
  await p.waitForFunction(()=>dirty&&!state.text.includes('r34998'));
  assert.equal(await q('.table-fragment input:focus').inputValue(),'v34997');
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size&&state.text.endsWith('t34999 |'));
  await k.press('Control+y');
  await p.waitForFunction(()=>dirty&&!state.text.includes('r34998'));
  const prefix=source.slice(0,source.indexOf(row(34998)));
  await saved(p,q,prefix.replace(/\r?\n$/,''));
});

await test(async(p,k,f,q)=>{
  await setup(p);
  await rectangle(p,k,null);
  await k.press('Control+Shift+Backspace');
  assert.equal(await q('#stream-row-confirm').count(),0);
  assert.match(await q('#toast').textContent(),/表头/);
  await k.press('Escape');
  await rectangle(p,k,61);
  const dispatch=overrides=>p.evaluate(options=>document.activeElement.dispatchEvent(new KeyboardEvent(
    'keydown',{key:'Backspace',ctrlKey:true,shiftKey:true,bubbles:true,cancelable:true,...options})),overrides);
  for(const flag of [{repeat:true},{isComposing:true},{keyCode:229}])await dispatch(flag);
  assert.equal(await q('#stream-row-confirm').count(),0);
  assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size));
  await k.press('Control+Shift+Backspace');
  // The storage bytes can change while a confirmation is open even
  // when the LF projection and every selected coordinate still match.
  await p.evaluate(()=>{
    const part=flow.store.pieces[0];
    pageEdits.set(part.page,{text:part.raw.replace('\r\n','\n'),original:part.raw});
  });
  await q('#stream-row-confirm').getByText('确认删除').click();
  assert.match(await q('#toast').textContent(),/原文已变化/);
  assert.ok(await p.evaluate(()=>pageEdits.size===1&&pageEdits.get(0).text.includes('v61 | t61')));
});

await test(async(p,k,f,q)=>{
  await setup(p);
  await q('#view').click();await q('#readonly-mode').click();
  await p.getByText('r0',{exact:true}).click({modifiers:['Alt']});
  await p.getByText('v1',{exact:true}).click({modifiers:['Shift']});
  assert.equal(await q('#stream-grid-hint button').count(),0);
  await k.press('Control+Shift+Backspace');
  assert.equal(await q('#stream-row-confirm').count(),0);
  assert.ok(await p.evaluate(()=>state.readOnly&&!dirty&&!pageEdits.size));
});

await test(async(p,k,f,q)=>{
  const text='\ufeff'+source.slice(0,5000*64);
  await setup(p,text);
  assert.ok(await p.evaluate(()=>state.dense&&!state.large));
  await rectangle(p,k,63,true);
  await k.press('Control+Shift+Backspace');
  await q('#stream-row-confirm').getByText('确认删除').click();
  const expected=text.replace(row(62)+row(63),'');
  assert.ok(await p.evaluate(expected=>serialized()===expected,expected));
  await k.press('Control+z');
  assert.ok(await p.evaluate(text=>!dirty&&serialized()===text,text));
  await k.press('Control+y');
  await saved(p,q,expected);
});
console.log('whole-row rectangle deletion protects headers, mixed EOL, EOF, prior edits and changed source bytes');
