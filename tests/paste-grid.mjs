import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await k.insertText('|类别|数值|');
  await k.press('Enter');
  await k.insertText('不改');
  await k.press('Tab');
  const paste=text=>p.evaluate(text=>{
    const data=new DataTransfer();
    data.setData('text/plain',text);
    const e=new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true});
    document.activeElement.dispatchEvent(e);
    return e.defaultPrevented;
  },text);
  assert.ok(!await paste('一格'));
  assert.ok(await paste('甲\tA|B\r\n乙\t$y^2$\r\n'));
  assert.deepEqual(await q('.grid-editor input').evaluateAll(nodes=>nodes.map(n=>n.value)),
    ['类别','数值','','不改','甲','A|B','','乙','$y^2$']);
  assert.ok(await paste('"两\n行"\t丙'));
  assert.match(await q('#toast').innerText(),/跨行/);
  assert.equal(await q('input:focus').inputValue(),'甲');
  await k.press('Control+z');
  assert.deepEqual(await q('.grid-editor input').evaluateAll(nodes=>nodes.map(n=>n.value)),['类别','数值','不改','']);
  await k.press('Control+Shift+z');
  await q('#inline').click();
  assert.equal(await q('#paper msup').count(),1);
  assert.equal(await q('tbody tr:first-child td').last().innerText(),'A|B');
});
console.log('Rectangular clipboard paste expands Markdown tables and undoes in one step OK');
