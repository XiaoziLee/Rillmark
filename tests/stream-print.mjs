import assert from 'node:assert/strict';
import {test,browserType} from './browser.mjs';
import {readFile} from 'node:fs/promises';

const picture='data:image/png;base64,'+(await readFile('docs/media/Rillmark.png')).toString('base64');
const opening='\ufeff---\r\ntitle: 远行\r\nauthor: 作家\r\nprivate: 隐藏资料\r\n---\r\n\r\n'+
  '[toc]\n\n# 第一章\n\n![图]('+picture+')\n\n$$\n\\frac{x}{y}\n$$\n\n';
const middle=('<!-- 内部注释 '+'附'.repeat(16000)+' -->\n\n').repeat(48);
const closing='|甲|乙|\n|--|--:|\n|**行**|23|\n\n<!-- pagebreak -->\n\n'+
  '## 终章\n\n~~~mermaid\ngraph LR; A --> B\n~~~\n\n结尾';
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(20000);
  const limits=await p.evaluate(()=>{
    const ok=printBuffer(8,1);ok.write('<b>X</b>');
    const rejected=(units,nodes)=>{
      try{printBuffer(units,nodes).write('<b>X</b>');return false}
      catch(error){return error.message.includes('容量')}
    };
    return [ok.article().innerHTML,rejected(7,1),rejected(8,0)];
  });
  assert.deepEqual(limits,['<b>X</b>',true,true]);
  await p.evaluate(()=>{window.calls=0;window.print=()=>calls++});
  const pick=p.waitForEvent('filechooser');
  await q('#open').click();
  await (await pick).setFiles({name:'书稿.md',mimeType:'text/markdown',buffer:Buffer.from(opening+middle+closing)});
  await q('#paper.continuous .flow-run').first().waitFor();
  await k.press('Control+End');
  await p.waitForFunction(()=>flow.cursor().page===flow.store.total-1&&document.querySelector('textarea:focus'));
  await k.insertText('未保存');
  const original=await p.title();
  await q('#export').click();await q('#print-options').click();
  const dialog=q('#print-settings');
  await dialog.locator('[name=paper]').selectOption('a4');
  await q('#print-fields summary').click();
  await dialog.locator('[name=cover]').check();await dialog.locator('[name=yaml]').check();
  await dialog.locator('[type=submit]').click();
  await k.press('Control+p');
  await p.waitForFunction(()=>window.calls===1||document.querySelector('#stream-print-progress button:not([hidden])+button:not([hidden])')||
    document.querySelector('#toast')?.textContent.includes('无法打印'));
  assert.equal(await p.evaluate(()=>window.calls),1,await p.evaluate(()=>document.querySelector('#stream-print-progress')?.innerText||document.querySelector('#toast').textContent));
  await p.emulateMedia({media:'print'});
  const print=q('#print-document');
  assert.equal(await print.locator('.rm-cover-title').textContent(),'远行');
  assert.match(await print.locator('.rm-cover-author').textContent(),/作家/);
  assert.equal(await print.locator('img').getAttribute('src'),picture);
  assert.equal(await print.locator('td strong').textContent(),'行');
  assert.equal(await print.locator('mfrac').count(),1);
  assert.equal(await print.locator('svg').count(),1);
  assert.equal(await print.locator('h2.rm-print-break').textContent(),'终章');
  assert.equal(await print.locator('.doc-toc a').count(),2);
  assert.match(await print.textContent(),/结尾未保存/);
  assert.doesNotMatch(await print.textContent(),/隐藏资料|内部注释/);
  assert.equal(await p.title(),'远行');
  if(browserType.name()==='chromium'){
    const pdf=(await p.pdf({preferCSSPageSize:true,printBackground:true})).toString('latin1');
    assert.ok((pdf.match(/\/Type\s*\/Page\b/g)||[]).length>=3);
    assert.match(pdf,/\/MediaBox\s*\[0 0 59[45]\.\d+ 84[12]/);
  }
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  await p.emulateMedia({media:'screen'});
  assert.equal(await p.title(),original);
  assert.equal(await q('#print-layout,#print-document,.rm-print-info').count(),0);
  assert.deepEqual(await p.evaluate(()=>[pageBusy,dirty,pageEdits.size]),[false,true,1]);
  await k.press('Control+z');
  assert.equal(await p.evaluate(()=>pageEdits.size),0);
});

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(16000);
  await p.evaluate(async()=>{
    window.calls=0;window.print=()=>calls++;
    await webOpen(new File(['# 测试\n\n'+'a'.repeat(110000)+'<!--仅供核对-->[文档](../内部/资料.md)'+
      'b'.repeat(2090000)+'\n\n![网络](https://example.invalid/not-used.png)'],'长行.md'));
  });
  await q('#paper.continuous').waitFor();
  await q('#export').click();await q('#print').click();
  const dialog=q('#stream-print-progress');
  await dialog.getByText('继续打印').waitFor();
  assert.match(await dialog.innerText(),/超长块.*PDF.*源码.*隐藏注释.*路径.*图片/);
  assert.equal(await dialog.evaluate(box=>box.querySelector('button')===document.activeElement),true);
  assert.equal(await q('#print-document').count(),0);
  await k.press('Escape');await dialog.waitFor({state:'detached'});
  assert.deepEqual(await p.evaluate(()=>[calls,pageBusy,dirty]),[0,false,false]);
  assert.equal(await q('#print-document').count(),0);
  await k.press('Control+p');
  await dialog.getByText('继续打印').click();
  await p.waitForFunction(()=>calls===1);
  assert.equal(await p.evaluate(()=>document.querySelector('#print-document .stream-source')?.textContent
    .includes('<!--仅供核对-->[文档](../内部/资料.md)')),true);
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  assert.equal(await q('#print-document').count(),0);
});
console.log('Whole-manuscript print covers metadata, unsaved text, math, image, table, diagram, PDF and cancellation');
