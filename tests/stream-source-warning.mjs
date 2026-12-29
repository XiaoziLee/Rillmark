import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

// The concealed comment opener straddles a 64 KiB disk boundary.
// The large, complete code fence is intentional source and counts as zero.
const lead='\ufeff# 源码提示\r\n\r\n';
const raw='x'.repeat(65534-Buffer.byteLength(lead))+'<!--内部备注--> ![月亮](../个人相册/照片.png)'+'y'.repeat(68000);
const source=lead+raw+'\r\n\r\n<!--常规隐藏-->\n\n<!--过长注释 '+'甲'.repeat(100000)+'-->\n\n'+
  '~~~txt\n'+'x'.repeat(2100000)+'\n~~~\n\n## 末尾';
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(16000);
  await p.evaluate(async text=>webOpen(new File([text],'隐私.md')),source);
  await q('#paper.continuous').waitFor();
  const log=[];
  p.on('download',d=>log.push(d));
  const box=q('#stream-export-progress'),confirm=q('#stream-source-continue');
  const wait=async()=>{await box.waitFor({state:'detached'});await p.waitForFunction(()=>!pageBusy)};
  const launch=async mode=>{await q('#export').click();await q(mode).click()};
  const settings=async enabled=>{
    await q('#export').click();await q('#html-options').click();
    await q('#html-settings [name=rejectSource]').setChecked(enabled);
    await q('#html-settings [type=submit]').click();
  };
  await settings(true);await launch('#export-stream-html');await wait();
  assert.match(await q('#toast').textContent(),/按设置停止/);
  assert.equal(log.length,0);
  await settings(false);
  await launch('#export-plain');await confirm.waitFor();
  assert.match(await q('#stream-source-warning').textContent(),/^2 个超长块.*源码.*注释.*路径/);
  assert.equal(await box.evaluate(d=>d.querySelector('button')===document.activeElement),true);
  assert.ok(await box.evaluate(d=>d.scrollWidth<=d.clientWidth));
  await k.press('Enter');await wait();
  assert.match(await q('#toast').textContent(),/取消/);
  assert.equal(log.length,0);
  await launch('#export-plain');await confirm.waitFor();
  const saved=p.waitForEvent('download');
  await confirm.click();
  const text=await readFile(await (await saved).path(),'utf8');
  const body=text.match(/<pre class="stream-source"><code>([\s\S]*?)<\/code><\/pre>/)?.[1];
  assert.ok(body?.replace(/<\/?span>/g,'').includes('&lt;!--内部备注--&gt; ![月亮](../个人相册/照片.png)'));
  assert.ok(text.includes('&lt;!--过长注释')&&!text.includes('常规隐藏'));
  assert.equal((text.match(/<pre class="stream-source"><code>/g)||[]).length,2);
  assert.equal((text.match(/<pre class="stream-source stream-code">/g)||[]).length,1);
  assert.ok(!/<!--内部备注|<img\b/.test(text));
  assert.equal(log.length,1);
  await launch('#export-stream-html');await confirm.waitFor();
  await k.press('Escape');await wait();
  assert.equal(log.length,1);
  await launch('#export-stream-images');await confirm.waitFor();
  await p.evaluate(()=>loadFile({name:'下一份.md',text:'正确文稿'}));
  await wait();
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty,htmlExportOptions.rejectSource]),['正确文稿',false,false]);
  assert.equal(log.length,1);
},{width:360,height:540});
console.log('Only an explicit per-export decision reveals fallback source, cancellation and switching publish nothing');
