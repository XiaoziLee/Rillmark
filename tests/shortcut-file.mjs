import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  const box=q('#shortcuts-panel'),pane=q('#shortcut-profile');
  const field=pane.locator('textarea'),status=pane.locator('output');
  const click=name=>box.getByRole('button',{name,exact:true}).click();
  async function choose(buffer,name='笔记键位.json'){
    const picker=p.waitForEvent('filechooser');
    await click('打开文件…');
    await (await picker).setFiles({name,mimeType:'application/json',buffer:Buffer.from(buffer)});
  }
  await f.fill('保留我的原稿');await q('#view').click();await q('#shortcuts').click();
  await click('键位 JSON…');
  const draft='[["sup","F5"]]',loaded='[["sup","F6"]]';
  await field.fill(draft);
  for(const [data,warning] of [
    [[255,255],/UTF-8/],['',/非空/],[' '.repeat(16385),/16 KiB/],
    ['[["bold","Mod+KeyS"]]',/保留/],['{',/格式错误/]
  ]){
    await choose(data);await status.filter({hasText:warning}).waitFor();
    assert.equal(await field.inputValue(),draft);
  }
  await p.evaluate(()=>{
    const read=File.prototype.arrayBuffer;
    File.prototype.arrayBuffer=function(){
      if(this.name==='延迟.json')return new Promise(resolve=>window.releaseProfile=()=>resolve(read.call(this)));
      if(this.name==='短读.json')return Promise.resolve(new ArrayBuffer(2));
      return read.call(this);
    };
  });
  await choose(loaded,'短读.json');await status.filter({hasText:'读取失败'}).waitFor();
  assert.equal(await field.inputValue(),draft);
  await choose(draft,'延迟.json');await p.waitForFunction(()=>!!window.releaseProfile);
  await field.fill('[]');await p.evaluate(async()=>{await releaseProfile();await new Promise(resolve=>setTimeout(resolve,50))});
  assert.equal(await field.inputValue(),'[]');
  await choose('\ufeff'+loaded);await status.filter({hasText:'已打开'}).waitFor();
  assert.equal(await field.inputValue(),loaded);
  assert.equal(await p.evaluate(()=>localStorage.getItem('rillmark.shortcuts.v1')),null);
  await click('载入配置');await click('保存');
  assert.deepEqual(JSON.parse(await p.evaluate(()=>localStorage.getItem('rillmark.shortcuts.v1'))),{sup:'F6'});
  assert.equal(await f.inputValue(),'保留我的原稿');
},{width:390,height:720});
console.log('UTF-8 keyboard profile file import rejects partial reads, stale changes and reserved commands');
