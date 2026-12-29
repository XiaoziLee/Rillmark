import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(18000);
  const prefix='\ufeff# 开篇\r\n\r\n提示<!--常规注释--> [说明](../普通路径.md)\r\n\r\n';
  const raw='x'.repeat(65534-Buffer.byteLength(prefix))+'<!--本次需确认--> [来源](../受限路径.md)'+'y'.repeat(80000);
  const file=prefix+raw+'\r\n\r\n'+'z'.repeat(140000)+'\n\n~~~text\n'+'z'.repeat(2100000)+'\n~~~\n\n# 末行';
  await p.evaluate(async text=>webOpen(new File([text],'转换测试.md')),file);
  const box=q('#stream-export-progress'),accept=q('#stream-source-continue');
  let saves=0;
  p.on('download',()=>saves++);
  const launch=async()=>{
    await q('#export').click();await q('#export-text').click();
    await accept.waitFor();
    assert.match(await box.innerText(),/纯文本.*源码.*隐藏.*注释.*路径/);
    assert.equal(await box.evaluate(node=>node.querySelector('button')===document.activeElement),true);
    assert.equal(saves,0);
  };
  await launch();await k.press('Escape');await box.waitFor({state:'detached'});
  assert.deepEqual(await p.evaluate(()=>[pageBusy,dirty]),[false,false]);
  await launch();
  const pending=p.waitForEvent('download');
  await accept.click();
  const saved=await pending;
  assert.equal(saved.suggestedFilename(),'转换测试-导出.txt');
  const text=await readFile(await saved.path(),'utf8');
  assert.ok(text.includes(raw));
  assert.ok(!text.includes('常规注释')&&!text.includes('普通路径.md'));
  assert.ok(text.startsWith('开篇\n提示 说明\n')&&text.endsWith('末行\n'));
  assert.equal(saves,1);
  assert.equal(await p.evaluate(()=>pageBusy||dirty),false);
});
console.log('Plain text conversion asks once before publishing fallback source, even across multiple long blocks');
