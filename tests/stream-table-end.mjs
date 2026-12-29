import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

for(const end of ['','\r\n'])await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(12000);
  const start='\ufeff| 名称 | 内容 | 结果 |\r\n| --- | :---: | ---: |\r\n';
  const mid='| 中文 | 保留🌕 | **右栏** |\r\n'.repeat(74000);
  const tail='| 末行 | 乙 | 最后 |';
  const source=start+mid+tail+end;
  await p.evaluate(async text=>{
    await webOpen(new File([text],'长表.md'));
    await flow.jump({page:flow.store.total-1,offset:0},undefined,false);
  },source);
  await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending')&&!flow.reading);
  const cell=q('.table-fragment input:focus');
  const col=end?1:2,key=end?'Enter':'Tab';
  await p.evaluate(col=>{
    const at=state.text.indexOf('| 末行 |');
    if(at<0)throw Error('missing final row');
    draw(at+2,at+2,{fragmentRow:at,col,still:true});
  },col);
  assert.equal(await cell.inputValue(),end?'乙':'最后');
  await cell.evaluate((field,key)=>field.dispatchEvent(
    new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,repeat:true})),key);
  await p.waitForFunction(()=>!flow.reading);
  assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size));
  await k.press(key);
  await p.waitForFunction(col=>dirty&&document.activeElement?.dataset.col===String(col)
    &&document.activeElement.value==='',end?1:0);
  await cell.fill('新|🌿');
  const expected=start+mid+tail+'\r\n'+(end?'|  | 新\\|🌿 |  |':'| 新\\|🌿 |  |  |')+end;
  const verify=async text=>{
    const saved=p.waitForEvent('download');
    await k.press('Control+s');
    const bytes=await readFile(await (await saved).path());
    const reference=Buffer.from(text);
    assert.ok(bytes.equals(reference),'first difference at byte '+bytes.findIndex((v,i)=>v!==reference[i]));
  };
  await verify(expected);
  await k.press('Control+z');await p.waitForFunction(()=>!flow.reading&&!state.text.includes('新'));
  await k.press('Control+z');await p.waitForFunction(()=>!flow.reading&&!dirty);
  await verify(source);
  await k.press('Control+y');await p.waitForFunction(()=>!flow.reading&&dirty);
  await k.press('Control+y');await p.waitForFunction(()=>!flow.reading&&state.text.includes('新'));
  await verify(expected);
});
console.log('Long-table append at EOF keeps Tab and Enter columns, CRLF, no final newline, escapes, undo and redo bytes');
