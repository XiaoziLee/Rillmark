import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

await test(async(page,key,field,q)=>{
  const load=async(text,at=text.indexOf('\\badcontrol'))=>{
    await page.evaluate(({text,at})=>{loadFile({name:'fix.md',text});draw(at)},{text,at});
  };
  const selected=()=>field.evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd));
  const jump=async()=>{
    await q('.tex-issue').click();
    assert.equal(await field.evaluate(e=>e===document.activeElement),true);
  };
  const body='x=1+\n\\text{中🧭}+\\badcontrol';
  for(const [left,right] of [['$$','$$'],['\\[','\\]'],['~~~math','~~~']]){
    const text=left+'\n'+body+'\n'+right;
    await load(text);
    const issue=q('.equation-preview .tex-issue');
    assert.match(await issue.textContent(),/^第 2 行第 11 列 · 未识别的命令 \\badcontrol$/);
    await jump();
    assert.equal(await selected(),'\\badcontrol');
    assert.deepEqual(await page.evaluate(()=>[dirty,state.text]),[false,text]);
    await key.insertText('\\alpha');
    assert.equal(await q('.equation-preview math').count(),1);
    assert.equal(await q('.tex-issue').count(),0);
    assert.equal(await field.inputValue(),text.replace('\\badcontrol','\\alpha'));
    await key.press('Control+z');
    assert.equal(await field.inputValue(),text);
  }
  const partial='$$\n\\frac{1}\n$$';
  await load(partial,3);
  assert.match(await q('.tex-issue').textContent(),/缺少参数/);
  await jump();
  assert.equal(await field.evaluate(e=>e.selectionStart),partial.lastIndexOf('\n'));
  await key.insertText('{2}');
  assert.equal(await q('.equation-preview mfrac').count(),1);
  await q('#inline').click();
  const text='🧭 $a+\\alpha$ 和 $b+\\badcontrol$';
  await load(text);
  assert.match(await q('.inline-preview .tex-issue').textContent(),/第 1 行第 3 列/);
  await jump();
  assert.equal(await selected(),'\\badcontrol');
  await key.insertText('\\beta');
  assert.equal(await q('.inline-preview math').count(),1);
  await key.press('Control+z');
  assert.equal(await field.inputValue(),text);
  await key.press('Escape');
  assert.equal(await q('[data-tex-issue],.tex-issue').count(),0);
  const download=page.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await download).path(),'utf8');
  assert.doesNotMatch(html,/data-tex-(issue|reason)|点击定位/);
  assert.match(html,/\\badcontrol/);
});
console.log('Local TeX error spans, Unicode columns, selection, repair, undo and clean HTML OK');
