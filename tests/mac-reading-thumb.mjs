import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macTableWindow} from './helpers/mac-cell-file.mjs';

await test(async(p,k,f,q)=>{
  const {settle}=await macTableWindow(p,k,q,17500);
  await k.press('Escape');await settle();
  const read=()=>p.evaluate(()=>{
    const v=scrollPane.getBoundingClientRect();
    const row=[...paper.querySelectorAll('tbody tr')].find(t=>t.getBoundingClientRect().top>=v.top);
    if(!row||active||dirty||flow.parkedField)throw Error('Expected a clean table in reading mode');
    return {first:row.cells[0].textContent,dy:row.getBoundingClientRect().top-v.top,
      top:scrollPane.scrollTop,span:scrollPane.scrollHeight-scrollPane.clientHeight};
  });
  const scroll=async(top,span)=>{
    await p.evaluate(([top,span])=>{
      scrollPane.scrollTop=span?Math.round(top*(scrollPane.scrollHeight-scrollPane.clientHeight)/span):top;
    },[top,span]);
    await settle();
  };
  const middle=await read();
  const lower=async()=>{await scroll(Math.round(middle.span*.77));return read()};
  const b=await lower();
  await scroll(1e8);
  assert.equal((await read()).first.startsWith('r349'),true);
  for(const [ref,ratio] of [[middle,true],[b,false],[middle,false],[b,true]]){
    await scroll(ref.top,ratio?ref.span:0);
    const row=await read();
    assert.ok(row.first===ref.first&&Math.abs(row.dy-ref.dy)<=2,JSON.stringify({ref,row}));
  }
  // Delay a return to the middle and move on before its bytes arrive.
  // The superseded reply must not override the new scroll destination.
  await p.evaluate(top=>{
    const store=flow.store,fetch=store.fetch;
    store.fetch=(...args)=>new Promise(resolve=>{
      store.fetch=fetch;
      window.reply=()=>resolve(fetch(...args));
    });
    scrollPane.scrollTop=top;
  },middle.top);
  await p.waitForFunction(()=>!!window.reply&&flow.reading);
  await p.evaluate(()=>{scrollPane.scrollTop=scrollPane.scrollHeight;window.reply()});
  await settle();
  assert.equal((await read()).first.startsWith('r349'),true);
  await scroll(b.top,b.span);
  assert.equal((await read()).first,b.first);
  // The same row must remain editable after revisiting cached geometry.
  const row=q('tbody tr').filter({has:p.getByText(b.first,{exact:true})});
  const target=row.first().locator('td').nth(1);
  await target.click();
  await k.press('Meta+e');await k.insertText('海风');
  assert.equal(await p.evaluate(()=>active.fragmentCell.input.closest('tr').cells[0].textContent),b.first);
  await k.press('Meta+z');await settle();
  assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size));
},{width:830,height:760});
console.log('Repeated Mac thumb seeks in the reader retain the same physical rows and hand off to the right cell');
