import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.evaluate(async()=>{
    const rows=Array.from({length:3500},(_,i)=>('Row '+i+' **bold** ').padEnd(1022,'a')+'\n\n');
    await webOpen(new File(rows,'滚轮.md'));
  });
  await q('#scroll').hover();
  const position=()=>p.evaluate(()=>{
    const view=scrollPane.getBoundingClientRect();
    const lines=[...paper.querySelectorAll('p')].filter(el=>{
      const rect=el.getBoundingClientRect();
      return rect.bottom>view.top&&rect.top<view.bottom;
    });
    return lines.map(n=>Number(n.textContent.split(' ')[1]));
  });
  const scroll=async amount=>{
    await p.mouse.wheel(0,amount);
    await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(done)))));
    const seen=await position();
    assert.ok(seen.length,'wheel should not land on a blank viewport');
    for(let i=1;i<seen.length;i++)assert.equal(seen[i],seen[i-1]+1);
    return seen;
  };
  let rows=await position();
  assert.equal(rows[0],0);
  for(let i=0;i<100&&rows[0]<66;i++){
    const next=await scroll(470);
    assert.ok(next[0]>=rows[0]&&next[0]<=rows.at(-1)+1,'wheel skipped a paragraph: '+rows+' to '+next);
    rows=next;
  }
  assert.ok(rows[0]>=66,'crossed a 64 KiB read boundary');
  for(let i=0;i<6;i++)rows=await scroll(-480);
  assert.ok(rows[0]<64);
  const target=q('.flow-run p').filter({hasText:'Row 63 '}).first();
  await target.click();
  await f.fill('Row 63 **修改**');
  await k.press('Escape');
  assert.equal(await q('strong').filter({hasText:'修改'}).count(),1);
  assert.equal(await p.evaluate(()=>pageEdits.size),1);
});
console.log('real wheel moves both directions through row 64 without a blank viewport or skipped paragraph');
