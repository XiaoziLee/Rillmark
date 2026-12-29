import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await f.fill('字 **中文** [Rust](https://example.invalid/a)');
  await f.evaluate(el=>el.setSelectionRange(2,el.value.length));
  const wait=value=>p.waitForFunction(v=>document.querySelector('#count').textContent===v,value);
  await wait('选中 3 字');
  await q('#count').click();
  assert.match(await q('#selected-count').textContent(),/^选中字数 3\n40 个源码字符/);
  await k.press('Escape');await k.press('Escape');
  await q('#paper strong').evaluate(node=>getSelection().selectAllChildren(node));
  await wait('选中 2 字');
  await p.evaluate(()=>getSelection().removeAllRanges());
  await wait('4 字');
});
await test(async(p,k,f,q)=>{
  const workers=[];
  p.on('worker',w=>workers.push(w.url()));
  const expected=await p.evaluate(async()=>{
    const line='**中文** [Rust](https://example.invalid/long) 🧪\n\n';
    await webOpen(new File(['\ufeff'+line.repeat(54000)],'跨段统计.md'));
    const last=(await flow.store.fetch(12,1))[0];
    const b={page:12,offset:pagePlain(last.text,12).indexOf('🧪')+2};
    streamSelection.select(b,{page:0,offset:0});
    return {words:Math.ceil((last.offset-3)/new TextEncoder().encode(line).length)};
  });
  assert.ok(expected.words>9000);
  await p.waitForFunction(()=>/^选中 [\d,]+ 字/.test(document.querySelector('#count').textContent));
  assert.equal(workers.length,1);
  const correct=await p.evaluate(()=>call({op:'stats',text:streamSelection.current.data.text}));
  assert.equal(await q('#count').textContent(),'选中 '+correct.words.toLocaleString('zh-CN')+' 字');
  await q('#count').click();
  assert.match(await q('#selected-count').textContent(),/个源码字符/);
  assert.match(await q('#stats-summary').textContent(),/按需/);
  await k.press('Escape');
  assert.ok(await p.evaluate(()=>!!streamSelection.current));
  await p.evaluate(()=>{
    streamSelection.select({page:0,offset:2},{page:0,offset:4});
  });
  await p.waitForFunction(()=>document.querySelector('#count').textContent==='选中 2 字');
  await k.press('Escape');
  await p.waitForFunction(()=>document.querySelector('#count').textContent.includes('MiB'));
  assert.ok(await p.evaluate(()=>!dirty&&!streamSelection.current));
});
