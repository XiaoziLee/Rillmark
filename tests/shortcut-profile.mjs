import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const box=q('#shortcuts-panel'),profile=q('#shortcut-profile'),field=profile.locator('textarea');
  const control=name=>box.getByRole('button',{name,exact:true});
  const open=async()=>{await q('#view').click();await q('#shortcuts').click()};
  const edit=async()=>{await control('键位 JSON…').click();await field.waitFor()};
  const store=()=>p.evaluate(()=>localStorage.getItem('rillmark.shortcuts.v1'));
  const swap='[["bold","Mod+KeyI"],["italic","Mod+KeyB"],["sup","F6"],["strike",""]]';
  await f.fill('文稿内容勿导出');
  await open();await edit();
  const original=await field.inputValue(),rows=new Map(JSON.parse(original));
  assert.ok(rows.size>=40&&!original.includes('文稿内容'));
  assert.equal(rows.get('italic'),'Mod+KeyI');
  assert.ok(await box.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
  for(const [raw,message] of [
    ['{',/格式/],['{}',/数组/],['[["__proto__","F6"]]',/第 1 项/],
    ['[["bold","F6"],["bold","F2"]]',/两次/],['[["bold",false]]',/格式/],
    ['[["bold","Mod+KeyS"]]',/保留/],['[["bold","Mod+KeyI"]]',/已用于/],
    [' '.repeat(16384)+'[]',/过长/]
  ]){
    await field.fill(raw);await control('载入配置').click();
    assert.match(await profile.locator('output').textContent(),message);
    assert.equal(await field.getAttribute('aria-invalid'),'true');
    assert.equal(await store(),null);
  }
  await k.press('Escape');await profile.waitFor({state:'detached'});
  await edit();assert.equal(await field.inputValue(),original);
  await field.fill(swap);await control('载入配置').click();
  assert.match(await box.locator('output').textContent(),/4 项/);
  await control('取消').click();assert.equal(await store(),null);
  await open();await edit();
  await field.fill(swap);await control('载入配置').click();
  await control('保存').click();
  assert.deepEqual(JSON.parse(await store()),Object.fromEntries(JSON.parse(swap)));
  await f.focus();await f.selectText();await k.press('Control+i');
  assert.equal(await f.inputValue(),'**文稿内容勿导出**');
  await k.press('Control+z');
  await p.reload();await q('body[data-ready]').waitFor();
  await open();await edit();
  assert.equal(new Map(JSON.parse(await field.inputValue())).get('sup'),'F6');
  await field.fill('[]');await control('载入配置').click();
  await control('保存').click();
  assert.deepEqual(JSON.parse(await store()),{});
},{width:390,height:710});
console.log('Portable shortcuts validate before apply, swap atomically, cancel, persist and reset');
