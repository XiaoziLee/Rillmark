import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {setup,source} from './helpers/long-rows.mjs';

// The loaded window ends inside this table, even at a physical line boundary.
await test(async(p,k,f,q)=>{
  await setup(p);
  await p.evaluate(()=>atData(17));
  const input=q('.table-fragment input:focus');
  assert.equal(await input.inputValue(),'v17');
  await input.evaluate(el=>el.setSelectionRange(1,3,'backward'));
  for(const command of ['formula','insert-table','insert-code-block','insert-toc']){
    await q('#'+command).click();
    assert.deepEqual(await p.evaluate(()=>[dirty,pageEdits.size,active?.fragmentCell?.capture().selection]),
      [false,0,[1,3,'backward']],command+' must not split a table');
    assert.match(await q('#toast').textContent(),/表格末尾/);
  }
  await k.insertText('改');
  assert.equal(await input.inputValue(),'v改');
  await k.press('Escape');
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty);
});

// The actual end can be several fragments away. Insert after the final
// physical row and keep the following paragraph and the edited cell.
await test(async(p,k,f,q)=>{
  const table=source.slice(0,64000).trimEnd();
  const tail='\r\n\r\n后文\r\n\r\n'+'z'.repeat(2100000);
  await setup(p,table+tail);
  await p.evaluate(()=>atData(17));
  await k.insertText('长🌙');
  const before=await p.evaluate(()=>state.text);
  const at=before.indexOf('\n\n后文');
  assert.ok(at>50000&&before.includes('v17长🌙'));
  const verify=async value=>assert.ok(await p.evaluate(async expected=>
    (await patchedWebDocument(browserFile,sortedPatches()).text())===expected,
    table.replace('v17 |','v17长🌙 |')+value+tail));
  await q('#formula').click();
  await verify('\r\n\r\n$$\r\n\r\n$$');
  await k.press('Control+z');
  await p.waitForFunction(()=>!flow.reading);
  await verify('');
  await p.evaluate(()=>atData(20));
  await q('#insert-toc').click();
  await verify('\r\n\r\n[toc]');
});

await test(async(p,k,f,q)=>{
  await setup(p,'~~~rust\n'+'let x = 1;\n'.repeat(195000)+'~~~\n');
  await p.evaluate(()=>draw(16));
  assert.equal(await p.evaluate(()=>!!active.block.literal),true);
  await q('#insert-table').click();
  assert.equal(await p.evaluate(()=>dirty),false);
  assert.match(await q('#toast').textContent(),/代码块末尾/);
});
console.log('Fragmented blocks insert at a verified document boundary only');
