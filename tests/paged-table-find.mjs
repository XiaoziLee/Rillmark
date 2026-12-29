import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const table='|列一|列二|\r\n|---|---|\n|普通|甲目标|\r\n|另行|乙目标|\n\n';
  const lead=table.slice(0,table.indexOf('标'));
  const prefix='\ufeff'+'x'.repeat(65536-3-4-Buffer.byteLength(lead))+'\r\n\r\n';
  await p.evaluate(async({prefix,table})=>{
    await webOpen(new File([prefix,table,'后续文稿\n\n'.repeat(200000)],'查表.md'));
  },{prefix,table});
  await k.press('Control+f');
  const query=q('#page-search input[type=search]'),value=q('#page-search input[type=text]');
  const one=p.getByRole('button',{name:'替换当前匹配'});
  await query.fill('目标');
  async function find(label,reverse=false,wrapped=false){
    await query.press(reverse?'Shift+Enter':'Enter');
    await p.waitForFunction(()=>document.querySelector('#page-search output')?.textContent.includes('找到'));
    assert.equal(await one.isEnabled(),true);
    assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart-1,el.selectionEnd)),label);
    assert.equal((await q('#page-search output').textContent()).includes('循环'),wrapped);
    assert.equal(await q('.grid-editor').count(),0);
  }
  await find('甲目标');
  await find('乙目标');
  await find('甲目标',false,true);
  await find('乙目标',true,true);
  await find('甲目标',true);
  await value.fill('新值');
  await one.click();
  await p.waitForFunction(()=>document.querySelector('#page-search output').textContent==='已替换 1 处');
  const raw=await p.evaluate(()=>flow.store.pieces.map(x=>x.raw).join(''));
  assert.ok(raw.startsWith(prefix+table.replace('甲目标','甲新值')));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size&&!flow.reading);
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'目标');
  await q('#page-regex').click();
  await query.fill('(甲)目标');
  await query.press('Enter');
  await p.waitForFunction(()=>document.querySelector('#page-search output').textContent.includes('找到'));
  await value.fill('[$1]');
  await one.click();
  await p.waitForFunction(()=>document.querySelector('#page-search output').textContent==='已替换 1 处');
  assert.ok(await p.evaluate(()=>state.text.includes('|普通|[甲]|')));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size&&!flow.reading);
  await k.press('Escape');
  await k.press('Escape');
  await q('#paper td').filter({hasText:'甲目标'}).click();
  assert.equal(await q('.grid-editor input:focus').inputValue(),'甲目标');
});
