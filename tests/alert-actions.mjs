import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.ipc={postMessage:()=>{}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const select=id=>q('#headings').selectOption('alert-'+id);
  const menu=id=>p.evaluate(id=>rillNative({type:'menu',command:'alert-'+id}),id);
  await f.fill('🌙甲\n乙');
  await f.selectText();await select('tip');
  assert.equal(await f.inputValue(),'> [!TIP]\n> 🌙甲\n> 乙');
  await k.press('Escape');await q('.markdown-alert-tip').waitFor();
  const click=()=>q('.markdown-alert p').last().click();
  for(const id of ['warning','caution','important','note']){
    await click();await menu(id);await k.press('Escape');
    await q('.markdown-alert-'+id).waitFor();
    assert.equal(await q('.markdown-alert').count(),1);
    assert.equal(await p.evaluate(()=>state.text),'> [!'+id.toUpperCase()+']\n> 🌙甲\n> 乙');
  }
  await click();await k.press('Shift+F10');await q('#prose-menu [data-action=alert-plain]').click();
  assert.equal(await f.inputValue(),'> 🌙甲\n> 乙');
  await k.press('Control+z');
  assert.match(await p.evaluate(()=>state.text),/\[!NOTE\]/);
  await p.evaluate(()=>loadFile({name:'稿.md',text:'\ufeff外\r\n\r\n中间\r\n\r\n尾'}));
  await q('#paper p').nth(1).click();await select('tip');
  assert.equal(await p.evaluate(()=>serialized()),'\ufeff外\r\n\r\n> [!TIP]\r\n> 中间\r\n\r\n尾');
  await k.press('Control+z');
  assert.equal(await p.evaluate(()=>serialized()),'\ufeff外\r\n\r\n中间\r\n\r\n尾');
  await p.evaluate(()=>loadFile({name:'标题.md',text:''}));
  await select('important');await k.insertText('填写内容');await k.press('Escape');
  assert.equal(await q('.markdown-alert-important p').last().textContent(),'填写内容');
  await q('#view').click();await q('#readonly-mode').click();
  await menu('warning');assert.equal(await q('.markdown-alert-important').count(),1);
});
await test(async(p,k,f,q)=>{
  await p.evaluate(()=>webOpen(new File(['长文第一段\n\n','中间\n\n'.repeat(320000)],'长稿.md')));
  await q('#paper p').first().click();
  await q('#headings').selectOption('alert-warning');await k.press('Escape');
  assert.equal(await q('.markdown-alert-warning').count(),1);
  assert.equal(await p.evaluate(()=>pageEdits.size),1);
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  assert.equal(await p.evaluate(()=>state.text.split('\n')[0]),'长文第一段');
  if(await f.count())await f.press('Escape');
  assert.equal(await q('#paper p').first().textContent(),'长文第一段');
});
console.log('Five alert choices, switching, ordinary quotes, long documents, CRLF, undo and read-only controls');
