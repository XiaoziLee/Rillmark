import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const header='| 名称 | 内容 | 结果 |\r\n| --- | :---: | ---: |\n';
  const first='| 初始 | 一\\|二';
  const before='\ufeff'+'x'.repeat(65536-3-4-Buffer.byteLength(header+first)-1)+'\r\n\r\n';
  const source=before+header+first+'🌏 | 保留 |\r\n'+
    Array.from({length:70000},(_,i)=>'| 编号'+i+' | 数值 | **右栏** |'+(i%3?'\n':'\r\n')).join('');
  await p.evaluate(async text=>{
    await webOpen(new File([text],'超长表.md'));
    await flow.jump({page:1,offset:1},undefined,false);
  },source);
  const firstCell=q('#paper .table-fragment td').filter({hasText:'一|二'}).first();
  await firstCell.click();
  const input=q('#paper .table-fragment input:focus');
  assert.equal(await input.inputValue(),'一|二🌏');
  assert.equal(await q('#paper .grid-editor input').count(),1);
  await input.evaluate(el=>el.setSelectionRange(2,3));
  const client=await p.context().newCDPSession(p);
  await client.send('Input.imeSetComposition',{text:'san',selectionStart:3,selectionEnd:3});
  assert.ok(await p.evaluate(()=>composing&&!dirty&&!pageEdits.size));
  assert.equal(await p.evaluate(()=>flow.jump({page:8,offset:0})),false);
  await client.send('Input.insertText',{text:'三'});
  assert.equal(await input.inputValue(),'一|三🌏');
  await p.waitForFunction(()=>!composing&&dirty);
  await k.press('Tab');
  assert.equal(await input.inputValue(),'保留');
  await k.press('Shift+Tab');
  assert.equal(await input.inputValue(),'一|三🌏');
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  await k.press('Escape');
  assert.equal(await firstCell.textContent(),'一|二🌏');
  await k.press('Control+y');
  await p.waitForFunction(()=>state.text.includes('一\\|三🌏'));
  await k.press('Escape');
  await p.evaluate(()=>flow.jump({page:24,offset:125},undefined,false));
  await q('#paper [data-repeated]').first().waitFor();
  const number=await p.evaluate(()=>{
    const rect=scrollPane.getBoundingClientRect();
    const row=[...paper.querySelectorAll('tbody tr')].find(tr=>{
      const box=tr.getBoundingClientRect();
      return box.top>rect.top+30&&box.bottom<rect.bottom-10;
    });
    return row?.cells[0].textContent;
  });
  assert.match(number,/^编号\d+$/);
  const row=q('#paper tbody tr').filter({has:p.getByText(number,{exact:true})});
  await row.locator('td').nth(1).click();
  assert.equal(await input.inputValue(),'数值');
  await input.fill('远|方\\');
  await k.press('Control+l');
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),
    '| '+number+' | 远\\|方\\ | **右栏** |');
  await k.press('Escape');
  const download=p.waitForEvent('download');
  await q('#save').click();
  const bytes=await readFile(await (await download).path());
  const expected=source.replace(first,'| 初始 | 一\\|三').replace(number+' | 数值 |',number+' | 远\\|方\\ |');
  assert.ok(bytes.equals(Buffer.from(expected)),'only selected cells may change, preserving raw mixed endings');
  assert.ok(await p.evaluate(()=>flow.store.pieces.length<=3&&paper.querySelectorAll('input').length<=1));
});
console.log('one real cell at a time, UTF-8 seam, IME, escaped pipes, distant edits, tab, undo and exact save');
