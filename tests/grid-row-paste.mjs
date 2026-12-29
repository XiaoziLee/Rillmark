import {test} from './browser.mjs';
import assert from 'node:assert/strict';

const text='| A | B | C |\n|:---|:---:|---:|\n| 旧 | 一 | 行 |\n| 旧 | 二 | 行 |';
await test(async(p,k,f,q)=>{
  const paste=async(value,mod='Control')=>p.evaluate(({value,mod})=>{
    const input=document.activeElement;
    input.dispatchEvent(new KeyboardEvent('keydown',{key:'v',bubbles:true,cancelable:true,
      ctrlKey:mod==='Control',metaKey:mod==='Meta'}));
    const e=new ClipboardEvent('paste',{clipboardData:new DataTransfer(),bubbles:true,cancelable:true});
    e.clipboardData.setData('text/plain',value);
    if(input.dispatchEvent(e))throw Error('paste bypassed table');
  },{value,mod});
  const parse=()=>p.evaluate(()=>call({op:'grid',action:'parse',text:state.text}));
  const focus=()=>q('.grid-editor input:focus').getAttribute('data-col');
  await p.evaluate(text=>loadFile({name:'粘贴.md',text}),text);
  const original=await parse();
  await q('td').nth(2).click();await k.press('Control+l');
  await paste('未改动\t"未闭合');
  assert.equal(await q('tr[aria-selected=true]').count(),1);
  assert.deepEqual(await parse(),original);
  await paste('甲\tB|C\t\r\n乙\t"中\t间"\t**末**','Meta');
  const updated=await parse();
  assert.deepEqual(updated.rows,[['A','B','C'],['甲','B|C',''],['乙','中\t间','**末**']]);
  assert.deepEqual(updated.align,original.align);
  assert.equal(await focus(),'2');
  assert.equal(await q('tr[aria-selected=true]').count(),0);
  await k.press('Escape');await k.press('Control+z');
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),[text,false]);
  await k.press('Control+y');assert.deepEqual(await parse(),updated);

  // An ordinary cell paste keeps the current column.
  await k.press('Escape');await q('td').nth(1).click();
  await paste('丙\t丁');
  assert.deepEqual((await parse()).rows[1],['甲','丙','丁']);
});
console.log('Selected-row paste starts at column one and retains focus, cell paste keeps the current column');
