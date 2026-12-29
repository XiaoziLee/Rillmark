import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {webcrypto} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import {test} from './browser.mjs';

const code=(await Promise.all(['pages','web-recovery'].map(name=>
  readFile(new URL('../ui/'+name+'.js',import.meta.url),'utf8')))).join('\n');
const api=runInNewContext(code+'\nwebRecovery',{Blob,TextDecoder,crypto:webcrypto,LIMIT:2097152});
const page=65536,old='\ufeff原稿\r\n\r\n',fresh='\ufeff编辑🍏\r\n\r\n';
const pad='x'.repeat(page-Buffer.byteLength(old)-1)+'\r';
const erased='y'.repeat(page),tail='\n'+'文档\r\n\n'.repeat(260000);
const source=new Blob([old,pad,erased,tail,new Uint8Array([0xff,0x80,13,10])]);
const entries=[{page:0,original:old+pad,text:fresh+pad},{page:1,original:erased,text:''}];
const backup=await api.encode(source.size,entries);
const restored=await api.rebuild(backup,source);
assert.equal(restored.count,2);
assert.deepEqual(Buffer.from(await restored.blob.arrayBuffer()),
  Buffer.concat([Buffer.from(fresh+pad+'\r'+tail),Buffer.from([255,128,13,10])]));
const changed=new Blob([source.slice(0,page),'z',source.slice(page+1)]);
await assert.rejects(api.rebuild(backup,changed),/第 2 个区段原文不一致/);
await assert.rejects(api.rebuild(backup,source.slice(0,-1)),/长度/);
await assert.rejects(api.rebuild(backup,source,()=>false),/切换/);
await assert.rejects(api.rebuild(backup.slice(0,-1),source),/校验/);
await assert.rejects(api.rebuild({size:backup.size,arrayBuffer:()=>backup.slice(0,-1).arrayBuffer()},source),/完整/);
const result=await api.rebuild(backup,new Blob([source.slice(0,-1),'Q']));
assert.equal(await result.blob.slice(-1).text(),'Q','unchanged ranges always come from selected base');
let valid=true;
await assert.rejects(api.rebuild(backup,{size:source.size,slice(a,b){
  valid=false;return source.slice(a,b);
}},()=>valid),/切换/);

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  await p.evaluate(async()=>{
    await webOpen(new File(['\ufeff旧稿\r\n\r\n','abc\n\n'.repeat(500000)],'恢复样稿.md'));
  });
  await k.press('Control+Home');await f.fill('改后🪐');
  const show=async()=>{await q('#export').click();await q('#web-edit-backup').click()};
  await show();
  const box=q('#web-recovery'),picker=box.locator('input'),download=q('#web-recovery-restore');
  assert.ok(await picker.isDisabled());
  const ready=p.waitForEvent('download');await q('#web-recovery-save').click();
  const file=await readFile(await (await ready).path());
  await q('#web-recovery-close').click();await box.waitFor({state:'detached'});
  await k.press('Control+z');await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  await show();await box.locator('summary').click();
  const choose=buffer=>picker.setInputFiles({name:'修改备份.rillmark-edits',mimeType:'application/octet-stream',buffer});
  await choose(file);
  await p.waitForFunction(()=>!document.querySelector('#web-recovery-restore').disabled);
  await choose(file.subarray(0,file.length-1));
  await box.getByText(/校验失败/).waitFor();
  assert.ok(await download.isDisabled(),'invalid selection revokes previous valid result');
  await choose(file);
  await box.getByText(/未核对其余文字/).waitFor();
  const done=p.waitForEvent('download');
  await download.click();
  const dl=await done;
  assert.equal(dl.suggestedFilename(),'恢复样稿-恢复副本.md');
  assert.deepEqual(await readFile(await dl.path()),Buffer.from('\ufeff改后🪐\r\n\r\n'+'abc\n\n'.repeat(500000)));
  await k.press('Escape');
  assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size&&state.text.startsWith('旧稿')));
  await k.press('Control+y');await p.waitForFunction(()=>dirty&&pageEdits.size===1);
  console.log('Restored a separate download without changing the original editor, its history or untouched bytes');
},{width:370,height:620});
