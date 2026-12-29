import assert from 'node:assert/strict';
import {test} from './browser.mjs';

for (const large of [false,true]) await test(async (page,keys,field,q)=>{
  const before=await page.evaluate(async large=>{
    const top='起点🙂[^乙]，再次引用[^乙]。\r\n\r\n';
    const example='~~~text\r\n'+(large?'x'.repeat(72000)+'\r\n':'')+'[^乙]: 代码里的示例\r\n~~~\r\n\r\n';
    const gap='中间段落\r\n\r\n'.repeat(large?13000:4400);
    const note='[^乙]: 真实的 **说明** 🙂\r\n\r\n';
    const tail='后续内容\n\n'.repeat(large?160000:100);
    await webOpen(new File(['\ufeff',top,example,gap,note,tail],'脚注.md'));
    window.noteReads=[];
    if (large) {
      const fetch=flow.store.fetch;
      flow.store.fetch=(i,n)=>{window.noteReads.push([i,n]);return fetch(i,n);};
    }
    return {large:state.large,dense:state.dense};
  },large);
  assert.deepEqual(before,{large,dense:!large});
  const refs=q('#paper span.footnote-ref');
  await refs.first().waitFor();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await page.evaluate(()=>window.noteReads.length),0);
  await refs.nth(1).hover();
  await page.waitForFunction(()=>document.querySelector('#footnote-preview')?.textContent.includes('真实的 说明 🙂'));
  assert.deepEqual(await refs.allTextContents(),['1','1']);
  await refs.nth(1).click();
  const note=q('#paper aside.footnote');
  await note.waitFor();
  await page.waitForFunction(()=>document.activeElement.matches('aside.footnote'));
  assert.ok((await note.textContent()).includes('真实的'));
  if (large) {
    const reads=await page.evaluate(()=>window.noteReads);
    assert.ok(reads.length && reads.every(([i,n])=>i+n<12),JSON.stringify(reads));
  }
  await note.getByRole('button',{name:'返回脚注 1 的第 2 处引用'}).click();
  await page.waitForFunction(()=>document.activeElement.matches('.footnote-ref'));
  assert.ok(await refs.nth(1).evaluate(el=>document.activeElement===el));
  assert.equal(await page.evaluate(()=>state.caret),'起点🙂[^乙]，再次引用'.length);

  await refs.first().press('Enter');
  await note.locator('p').click();
  await field.fill('[^乙]: 修改后的说明 🌙');
  await field.press('Escape');
  await page.evaluate(()=>flow.jump({page:0,offset:0},undefined,false));
  await refs.first().hover();
  await page.waitForFunction(()=>document.querySelector('#footnote-preview')?.textContent.includes('修改后的说明 🌙'));
  assert.ok(await page.evaluate(()=>dirty));
});

await test(async (page,keys,field,q)=>{
  // The definition can be encountered first. Keep its controls bounded
  // even when all the references are in one distant paragraph.
  await page.evaluate(async ()=>{
    const text='[^a]: 先定义\n\n'+'段落\n\n'.repeat(7600)+'引用[^a] '.repeat(27);
    await webOpen(new File([text],'先定义.md'));
  });
  await page.getByRole('button',{name:'查找脚注引用'}).click();
  await page.getByRole('button',{name:'下一组引用'}).click();
  await page.getByRole('button',{name:'返回脚注 1 的第 27 处引用'}).click();
  await page.waitForFunction(()=>document.activeElement.matches('.footnote-ref'));
  assert.ok(await q('#paper .footnote-ref').last().evaluate(el=>document.activeElement===el));
});

await test(async (page,keys,field,q)=>{
  // A delayed read from a previous document cannot move a new viewport.
  await page.evaluate(async ()=>{
    await webOpen(new File(['示例[^x]\n\n'+'正文\n\n'.repeat(320000)+'[^x]: 旧说明'],'旧文档.md'));
    const store=flow.store,read=store.fetch;
    store.fetch=async (i,n)=>{
      await new Promise(resolve=>window.resumeNoteScan=resolve);
      return read(i,n);
    };
  });
  await q('#paper .footnote-ref').click();
  await page.waitForFunction(()=>!!window.resumeNoteScan);
  await page.evaluate(async ()=>{
    await webOpen(new File(['新文档🙂'],'新文档.md'));
    window.resumeNoteScan();
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
  assert.equal(await page.evaluate(()=>state.text),'新文档🙂');
  assert.equal(await q('#footnote-preview').count(),0);
});

console.log('On-demand footnotes across dense and large-file pages, repeated links, dirty overlays and cancellation OK');
