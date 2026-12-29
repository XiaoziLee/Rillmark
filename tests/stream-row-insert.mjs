import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {setup,rectangle,saved,source,row} from './helpers/long-rows.mjs';

const blank='|  |  |  |';
await test(async(p,k,f,q)=>{
  await setup(p);
  const cell=q('.table-fragment input:focus');
  await p.evaluate(()=>atData(3));
  await cell.fill('仍须保留');
  await rectangle(p,k,1021);
  assert.ok(await p.evaluate(()=>flow.store.pieces.length>1));
  const bar=q('#stream-grid-hint');
  assert.equal(await bar.getByText('上方插入 2 行').count(),1,'insert above the entire selection');
  await bar.getByText('上方插入 2 行').click();
  assert.equal(await cell.inputValue(),'');
  assert.equal(await cell.getAttribute('data-col'),'1');
  assert.ok(await p.evaluate(blank=>state.text.includes((blank+'\n').repeat(2)+'| r1021 |'),blank));
  await k.press('Control+z');
  await p.waitForFunction(blank=>dirty&&state.text.includes('仍须保留')&&!state.text.includes(blank),blank);
  await rectangle(p,k,1022,true);
  await k.press('Control+Enter');
  assert.equal(await cell.inputValue(),'');
  await k.press('Enter');
  assert.equal(await cell.inputValue(),'');
  await k.press('Enter');
  assert.equal(await cell.inputValue(),'v1023');
  await k.press('Control+z');
  await p.waitForFunction(blank=>!state.text.includes(blank),blank);
  await k.press('Control+y');
  await p.waitForFunction(blank=>state.text.includes(blank),blank);
  await saved(p,q,source.replace('v3 |','仍须保留 |').replace(row(1022),row(1022)+(blank+'\n').repeat(2)));
});

await test(async(p,k,f,q)=>{
  await setup(p);
  await p.evaluate(()=>flow.jump({page:flow.store.total-1,offset:0},undefined,false));
  await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending'));
  await rectangle(p,k,34999,true);
  await q('#stream-grid-hint').getByText('下方插入 2 行').click();
  const cell=q('.table-fragment input:focus');
  assert.equal(await cell.inputValue(),'');
  await cell.fill('甲|🌏');
  await k.press('Enter');
  assert.equal(await cell.inputValue(),'');
  const expected=source+'\r\n|  | 甲\\|🌏 |  |\r\n'+blank;
  await saved(p,q,expected);
});

await test(async(p,k,f,q)=>{
  const text='\ufeff'+source.slice(0,5000*64);
  await setup(p,text);
  await rectangle(p,k,62);
  await k.press('Shift+ArrowDown');
  await k.press('Control+Shift+Enter');
  const expected=text.replace(row(62),(blank+'\r\n').repeat(3)+row(62));
  assert.ok(await p.evaluate(expected=>state.dense&&serialized()===expected,expected));
  await k.press('Control+z');
  assert.ok(await p.evaluate(text=>!dirty&&serialized()===text,text));
  await k.press('Control+y');
  await saved(p,q,expected);
});

await test(async(p,k,f,q)=>{
  const text='\ufeff'+source.slice(0,32767*64)+' '.repeat(44);
  assert.ok(Buffer.byteLength(text)<2*1024*1024&&Buffer.byteLength(text+(blank+'\r\n').repeat(2))>2*1024*1024);
  await setup(p,text);
  await rectangle(p,k,63);
  await k.press('Control+Enter');
  assert.match(await q('#toast').textContent(),/超过 2 MiB/);
  assert.ok(await p.evaluate(text=>state.dense&&!dirty&&serialized()===text,text));
});

await test(async(p,k,f,q)=>{
  await setup(p);
  await rectangle(p,k,null);
  await k.press('Control+Enter');
  assert.match(await q('#toast').textContent(),/表头/);
  assert.equal(await q('#stream-grid-hint button').count(),0);
  await k.press('Escape');
  await rectangle(p,k,61);
  await p.evaluate(()=>{
    for(const flag of [{isComposing:true},{keyCode:229},{repeat:true}]){
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown',
        {key:'Enter',ctrlKey:true,bubbles:true,cancelable:true,...flag}));
    }
  });
  assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size));
  await p.evaluate(()=>{pendingSave={large:true}});
  await k.press('Control+Enter');
  assert.match(await q('#toast').textContent(),/保存/);
  await p.evaluate(()=>{
    pendingSave=null;
    const part=flow.store.pieces[0];
    pageEdits.set(part.page,{text:part.raw.replace('\r\n','\n'),original:part.raw});
  });
  await k.press('Control+Enter');
  assert.match(await q('#toast').textContent(),/原文已变化/);
  assert.ok(await p.evaluate(blank=>!pageEdits.get(0).text.includes(blank),blank));
});
console.log('long-table insert above/below preserves prior edits, raw EOLs, EOF and a single undo');
