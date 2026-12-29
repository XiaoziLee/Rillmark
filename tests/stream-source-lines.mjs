import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const line='草稿 🌏 '.padEnd(40,'字')+'\r\n';
  const count=28000;
  await p.evaluate(async({line,count})=>{
    const source='\ufeff'+line.repeat(count)+'末行';
    await webOpen(new File([source],'多片源码.md'));
  },{line,count});
  assert.ok(await p.evaluate(()=>state.large));
  await k.press('Control+/');
  const rows=()=>q('#source-lines span').allTextContents();
  const wait=async n=>p.waitForFunction(n=>[...document.querySelectorAll('#source-lines span')].some(row=>row.textContent===String(n)),n);
  await wait(1);
  const first=(await rows()).map(Number);
  assert.equal(first[0],1);
  assert.ok(first.length>4&&first.length<=40);
  await k.press('Control+End');
  await p.waitForFunction(()=>!flow.reading&&flow.cursor().page===flow.store.total-1&&!!active?.field);
  await wait(count+1);
  const last=(await rows()).map(Number);
  assert.equal(last.at(-1),count+1);
  assert.deepEqual(last,Array.from({length:last.length},(_,i)=>count+2-last.length+i));
  await k.press('Enter');await k.insertText('新行');
  await wait(count+2);
  assert.ok(await p.evaluate(()=>dirty));
  await k.press('Control+z');
  if(await p.evaluate(()=>dirty))await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!flow.reading);
  await wait(count+1);
  assert.equal((await rows()).at(-1),String(count+1));
  await k.press('Control+/');
  assert.equal(await q('#source-lines').count(),0);
  assert.ok(await p.evaluate(()=>!dirty&&pageEdits.size===0));
});

await test(async(p,k,f,q)=>{
  await p.evaluate(async()=>{
    const text='开头\n'+'a'.repeat(42*65536)+'\n最后';
    await webOpen(new File([text],'超长单行.md'));
  });
  await k.press('Control+/');
  await p.waitForFunction(()=>document.querySelector('#source-lines span')?.textContent==='1');
  await p.evaluate(()=>flow.jump({page:20,offset:32768},undefined,false));
  await p.waitForFunction(()=>!flow.reading&&flow.cachedContext(flow.store.pieces[0].page)?.line===2);
  await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  assert.equal(await q('#source-lines span').count(),0,'continued long lines have no duplicate label');
  await k.press('Control+End');
  await p.waitForFunction(()=>document.querySelector('#source-lines span:last-child')?.textContent==='3');
  assert.deepEqual(await q('#source-lines span').allTextContents(),['3']);
  await p.evaluate(()=>loadFile({name:'换文稿.md',text:'新文稿'}));
  assert.equal(await q('#source-lines').count(),0);
  assert.ok(await p.evaluate(()=>!dirty&&serialized()==='新文稿'));
});
console.log('Raw long-file line numbers follow the document index, soft continuation, EOF edits and undo');
