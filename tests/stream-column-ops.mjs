import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

const fixed=(text,eol='\r\n')=>text.padEnd(64-eol.length,' ')+eol;
const header=fixed('| ID | Value | Tail |')+fixed('| --- | :---: | ---: |');
const lead='\ufeff# Before\r\n\r\n'+'x'.repeat(65600)+'\n\n'+header+fixed('| other | untouched | table |')+'\n';
const tail='\n# After\n\n'+header+fixed('| other | untouched | table |');
const row=i=>fixed('| r'+i+' | v'+i+' | t'+i+' |',i%5?'\r\n':'\n');
function fixture(count,irregular=false){
  return header+Array.from({length:count},(_,i)=>irregular&&i===18000?fixed('| missing |'):row(i)).join('');
}
async function setup(p,text,initial){
  await p.evaluate(async({text,start,initial})=>{
    await webOpen(new File([text],'columns.md'));
    window.focusRow=async (i,col=1)=>{
      const page=Math.floor((start+64*(i+2))/PAGE);
      await flow.jump({page,offset:0},undefined,false);
      const deadline=performance.now()+4000;
      while((paper.hasAttribute('data-context-pending')||flow.reading)&&performance.now()<deadline)
        await new Promise(resolve=>requestAnimationFrame(resolve));
      const at=state.text.indexOf('| r'+i+' |');
      if(at<0)throw Error('missing row '+i);
      draw(at+2,at+2,{fragmentRow:at,col,still:true});
    };
    await focusRow(initial);
  },{text,start:Buffer.byteLength(lead),initial});
}
async function open(k,q,label){
  await k.press('Shift+F10');
  await q('.grid-menu').getByText(label,{exact:true}).click();
  const box=q('#stream-grid-columns');
  await box.waitFor();
  return box;
}
async function staged(box){
  await box.locator('button:enabled').first().waitFor();
  await box.locator('button:not([autofocus]):enabled, button[hidden]').waitFor({state:'attached',timeout:12000});
  assert.ok(!await box.locator('button[hidden]').count(),await box.locator('output').textContent());
  return box.locator('button:not([autofocus])');
}
async function save(p,k,q,expected){
  await k.press('Escape');
  const download=p.waitForEvent('download');
  await q('#save').click();
  const value=await readFile(await (await download).path());
  assert.ok(value.equals(Buffer.from(expected)),'other tables, mixed endings, padding and unrelated edits must survive');
}

await test(async(p,k,f,q)=>{
  const table=fixture(35000);
  await setup(p,lead+table+tail,3);
  const cell=q('.table-fragment input:focus');
  await cell.fill('早先修改🌏');
  await p.evaluate(()=>focusRow(20000));
  assert.equal(await cell.inputValue(),'v20000');
  const box=await open(k,q,'在右侧插入列');
  const confirm=await staged(box);
  assert.match(await box.locator('output').textContent(),/35000 个数据行/);
  assert.ok(await p.evaluate(()=>pageBusy&&pageEdits.size===1));
  await confirm.click();
  await p.waitForFunction(()=>active?.fragmentCell?.input.value==='',null,{timeout:8000});
  assert.equal(await cell.getAttribute('data-col'),'2');
  assert.ok(await p.evaluate(()=>state.text.includes('| r20000 | v20000 |  | t20000 |')&&pageEdits.size>30));
  await k.press('Control+z');
  await p.waitForFunction(()=>dirty&&pageEdits.size===1&&state.text.includes('| r20000 | v20000 | t20000 |'));
  await k.press('Control+y');
  await p.waitForFunction(()=>pageEdits.size>30&&state.text.includes('| r20000 | v20000 |  | t20000 |'));
  const insert=table.replace('Value |','Value |  |').replace(':---: |',':---: | --- |')
    .replace(/( v\d+ \|)/g,'$1  |').replace('v3 |','早先修改🌏 |');
  await save(p,k,q,lead+insert+tail);
});

await test(async(p,k,f,q)=>{
  const table=fixture(35000);
  await setup(p,lead+table+tail,20000);
  const box=await open(k,q,'删除当前列');
  await staged(box);
  assert.match(await box.locator('output').textContent(),/35000 个非空数据格/);
  assert.equal(await p.evaluate(()=>document.activeElement.textContent),'取消');
  await k.press('Escape');
  assert.ok(await p.evaluate(()=>!dirty&&!pageBusy&&!pageEdits.size&&document.activeElement.value==='v20000'));
  await (await staged(await open(k,q,'删除当前列'))).click();
  await p.waitForFunction(()=>document.activeElement.value==='t20000',null,{timeout:8000});
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  await k.press('Control+y');
  await p.waitForFunction(()=>dirty&&pageEdits.size>30);
  await save(p,k,q,lead+table.replace(' Value |','').replace(' :---: |','').replace(/ v\d+ \|/g,'')+tail);
});
await test(async(p,k,f,q)=>{
  await setup(p,lead+fixture(72000)+tail,3);
  const box=await open(k,q,'在左侧插入列');
  await box.getByText(/8 MiB/).waitFor({timeout:15000});
  assert.ok(await box.locator('button[hidden]').count());
  await k.press('Escape');
  assert.ok(await p.evaluate(()=>!dirty&&!pageBusy&&!pageEdits.size&&document.activeElement.value==='v3'));
});

await test(async(p,k,f,q)=>{
  await setup(p,lead+fixture(35000,true)+tail,3);
  const cell=q('.table-fragment input:focus');
  await cell.fill('保留');
  const box=await open(k,q,'删除当前列');
  await box.getByText(/列数/).waitFor({timeout:9000});
  await k.press('Escape');
  assert.equal(await cell.inputValue(),'保留');
  assert.ok(await p.evaluate(()=>dirty&&!pageBusy&&pageEdits.size===1));
  await p.evaluate(()=>{
    const fetch=flow.store.fetch,hold=new Promise(resolve=>window.releaseColumn=resolve);
    flow.store.fetch=async(...args)=>{window.waitingColumn=true;await hold;return fetch(...args)};
  });
  await open(k,q,'在左侧插入列');
  await p.waitForFunction(()=>window.waitingColumn);
  await k.press('Escape');
  await cell.fill('等待时继续修改');
  await p.evaluate(()=>releaseColumn());
  await p.waitForTimeout(80);
  assert.equal(await cell.inputValue(),'等待时继续修改');
  assert.equal(await box.count(),0);
  assert.ok(await p.evaluate(()=>dirty&&!pageBusy&&pageEdits.size===1));
});
await test(async(p,k,f,q)=>{
  const table=fixture(35000).replace('v1022 |','甲\\|乙🌏 |');
  await setup(p,lead+table+tail,20000);
  const cell=q('.table-fragment input:focus');
  await cell.evaluate(el=>el.setSelectionRange(1,4,'backward'));
  const box=await open(k,q,'右移当前列');
  await (await staged(box)).click();
  const moved=()=>p.waitForFunction(()=>document.activeElement.value==='v20000'&&
    document.activeElement.dataset.col==='2',null,{timeout:10000});
  await moved();
  assert.deepEqual(await cell.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]),
    [1,4,'backward']);
  await (await staged(await open(k,q,'左移当前列'))).click();
  await p.waitForFunction(()=>document.activeElement.value==='v20000'&&document.activeElement.dataset.col==='1');
  await k.press('Control+z');
  await p.waitForFunction(()=>state.text.includes('| r20000 | t20000 | v20000 |'));
  const swapped=table.replace('Value | Tail','Tail | Value').replace(':---: | ---:','---: | :---:')
    .replace(/(v\d+|甲\\\|乙🌏) \| (t\d+) \|/g,'$2 | $1 |');
  await save(p,k,q,lead+swapped+tail);
});
await test(async(p,k,f,q)=>{
  await setup(p,lead+fixture(35000)+tail,3);
  await p.evaluate(()=>{pendingSave={large:true,live:true}});
  await k.press('Shift+F10');await q('.grid-menu').getByText('右移当前列').click();
  assert.equal(await q('#stream-grid-columns').count(),0);
  assert.match(await q('#toast').textContent(),/读取或保存/);
  await p.evaluate(()=>{pendingSave=null});
  const accept=await staged(await open(k,q,'右移当前列'));
  await p.evaluate(()=>pageChanged.forEach(fn=>fn(null)));
  await accept.click();
  assert.match(await q('#toast').textContent(),/变化/);
  assert.ok(await p.evaluate(()=>!pageBusy&&!pageEdits.size&&!dirty&&state.text.includes('| r3 | v3 | t3 |')));
});
console.log('whole table columns, matching headers, focus, exact undo/save, swaps, stale saves, budgets and cancellation');
