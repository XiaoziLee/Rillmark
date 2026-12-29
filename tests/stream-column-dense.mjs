import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

const heading='| 甲 | 乙 |\r\n| :--- | ---: |\n';
const source=count=>'\ufeff'+heading+('| a | b |'.padEnd(62,' ')+'\r\n').repeat(count);
async function setup(p,k,q,text){
  await p.evaluate(async text=>{
    await webOpen(new File([text],'稠密表.md'));
    draw(2,2,{fragmentRow:0,col:1,still:true});
  },text);
  assert.ok(await p.evaluate(()=>state.dense&&!state.large));
  assert.equal(await q('.table-fragment input:focus').inputValue(),'乙');
  await k.press('Shift+F10');
  await q('.grid-menu').getByText('在左侧插入列').click();
  return q('#stream-grid-columns');
}
await test(async(p,k,f,q)=>{
  const text=source(5000),box=await setup(p,k,q,text);
  await box.getByText('确认插入列').click();
  const cell=q('.table-fragment input:focus');
  assert.equal(await cell.inputValue(),'');
  assert.equal(await cell.getAttribute('data-col'),'1');
  await k.press('Control+z');
  assert.equal(await p.evaluate(()=>serialized()),text);
  await k.press('Control+y');
  await k.press('Escape');
  const download=p.waitForEvent('download');
  await q('#save').click();
  const expected=text.replace(' 乙 |','  | 乙 |').replace(' ---: |',' --- | ---: |')
    .replaceAll(' b |','  | b |');
  assert.ok((await readFile(await (await download).path())).equals(Buffer.from(expected)));
});
await test(async(p,k,f,q)=>{
  // In normalized LF text the changed document would still fit. With
  // its original BOM and CRLF bytes included it exceeds the ordinary cap.
  const text=source(31500),box=await setup(p,k,q,text);
  assert.ok(Buffer.byteLength(text)+31500*3>2*1024*1024);
  assert.ok(Buffer.byteLength(text.replaceAll('\r\n','\n'))+31500*3<2*1024*1024);
  await box.getByText(/超过 2 MiB/).waitFor({timeout:12000});
  await k.press('Escape');
  assert.ok(await p.evaluate(text=>!dirty&&!pageBusy&&serialized()===text,text));
});
console.log('dense long table columns retain mixed raw endings, one undo and the physical 2 MiB boundary');
