import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {setup,rectangle,saved,source,row} from './helpers/long-rows.mjs';

// Keep the physical separators in place when rotating the contents.
function move(text,first,down){
  const a=down?first:first-1;
  const lines=[a,a+1,a+2].map(n=>n===34999?row(n).trimEnd():row(n));
  const bodies=lines.map(s=>s.replace(/\r?\n$/,''));
  const order=down?[2,0,1]:[1,2,0];
  return text.replace(lines.join(''),order.map((from,i)=>bodies[from]+lines[i].slice(bodies[i].length)).join(''));
}

await test(async(p,k,f,q)=>{
  await setup(p);
  await p.evaluate(()=>atData(3));
  const cell=q('.table-fragment input:focus');
  await cell.fill('保留🌏');
  await rectangle(p,k,1021);
  const hint=q('#stream-grid-hint');
  assert.equal(await hint.getByText('下移所选行').count(),1);
  await hint.getByText('下移所选行').click();
  await p.waitForFunction(()=>state.text.indexOf('r1023 |')<state.text.indexOf('r1021 |'));
  assert.equal(await cell.inputValue(),'v1021');
  await k.press('Control+z');
  await p.waitForFunction(()=>dirty&&state.text.includes('保留🌏')&&state.text.indexOf('r1023 |')>state.text.indexOf('r1022 |'));
  await k.press('Control+y');
  await p.waitForFunction(()=>state.text.indexOf('r1023 |')<state.text.indexOf('r1021 |'));
  await saved(p,q,move(source,1021,true).replace('v3 |','保留🌏 |'));
});
await test(async(p,k,f,q)=>{
  await setup(p);
  await p.evaluate(()=>flow.jump({page:flow.store.total-1,offset:0},undefined,false));
  await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending'));
  await rectangle(p,k,34999,true);
  await k.press('Alt+ArrowDown');
  assert.match(await q('#toast').textContent(),/边界/);
  assert.equal(await p.evaluate(()=>dirty),false);
  await k.press('Alt+ArrowUp');
  await p.waitForFunction(()=>dirty&&state.text.trimEnd().endsWith('t34997 |'));
  assert.equal(await q('.table-fragment input:focus').inputValue(),'v34998');
  await saved(p,q,move(source,34998,false));
});
await test(async(p,k,f,q)=>{
  const text='\ufeff'+source.slice(0,6400*64);
  await setup(p,text);
  await rectangle(p,k,0);
  await k.press('Alt+ArrowUp');
  assert.match(await q('#toast').textContent(),/边界/);
  assert.equal(await p.evaluate(()=>dirty),false);
  await k.press('Escape');
  await rectangle(p,k,63,true);
  await k.press('Alt+ArrowDown');
  const expected=move(text,62,true);
  assert.ok(await p.evaluate(expected=>state.dense&&serialized()===expected,expected));
  await k.press('Control+z');
  assert.ok(await p.evaluate(text=>!dirty&&serialized()===text,text));
  await k.press('Control+y');
  await saved(p,q,expected);
});
await test(async(p,k,f,q)=>{
  await setup(p);
  await rectangle(p,k,null);
  await k.press('Alt+ArrowDown');
  assert.match(await q('#toast').textContent(),/表头/);
  await k.press('Escape');
  await rectangle(p,k,9);
  await p.evaluate(()=>{
    for(const flags of [{isComposing:true},{keyCode:229},{repeat:true}]){
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown',
        {key:'ArrowUp',altKey:true,bubbles:true,cancelable:true,...flags}));
    }
  });
  assert.equal(await p.evaluate(()=>dirty),false);
  await p.evaluate(()=>{pendingSave={large:true}});
  await k.press('Alt+ArrowDown');
  assert.match(await q('#toast').textContent(),/保存/);
  await p.evaluate(()=>{
    pendingSave=null;
    const part=flow.store.pieces[0];
    pageEdits.set(part.page,{text:part.raw.replace('\r\n','\n'),original:part.raw});
  });
  await k.press('Alt+ArrowUp');
  assert.match(await q('#toast').textContent(),/原文已变化/);
  assert.ok(await p.evaluate(()=>pageEdits.get(0).text.indexOf('r8 |')<pageEdits.get(0).text.indexOf('r9 |')));
});
console.log('Move selected data rows without crossing a header, normalizing a cell or losing previous edits');
