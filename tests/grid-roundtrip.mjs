import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const link='[中文路径](https://example.invalid/'+'segment/'.repeat(100)+'%20)';
  const one=['甲 | 乙  ','`a|b`',link,''];
  const two=['另一行','x','反斜杠\\|竖线','  '];
  const serialize=row=>'| '+row.map(s=>s.replace(/(\\*)\|/g,(_,slashes)=>slashes+slashes+'\\|')).join(' | ')+' |';
  const header=['文本','代码','链接','空白'],align=[':---','---:',':---:','---'];
  const table=rows=>'\ufeff序言\r\n\r\n'+rows.map(serialize).join('\r\n')+'\r\n\r\n结尾\r\n';
  const open=async(name,buffer,changed=false)=>{
    const pick=p.waitForEvent('filechooser');await q('#open').click();
    await (await pick).setFiles({name,mimeType:'text/markdown',buffer});
    if(changed)await p.getByRole('button',{name:'放弃更改'}).click();
    await p.waitForFunction(n=>state.name===n,name);
    assert.equal(await q('tbody td').count(),8);
  };
  const drag=async selector=>{
    const head=q(selector).first(),tail=q(selector).nth(1);
    const mid=async el=>{const b=await el.boundingBox();return [b.x+b.width/2,b.y+b.height/2]};
    await p.mouse.move(...await mid(head));await p.mouse.down();
    await p.mouse.move(...await mid(tail),{steps:6});await p.mouse.up();
  };
  const row=n=>q('.grid-editor tr').nth(n).locator('input').evaluateAll(es=>es.map(e=>e.value));
  await open('表格.md',Buffer.from(table([header,align,one,two])));
  await q('td').first().click();
  assert.deepEqual(await row(1),one);assert.deepEqual(await row(2),two);
  await k.press('Control+l');
  const tsv=await p.evaluate(()=>{
    // Firefox can create its own DataTransfer for synthetic clipboard
    // events. Inspect the actual object passed to the editor's handler.
    const copy=new ClipboardEvent('copy',{clipboardData:new DataTransfer(),bubbles:true,cancelable:true});
    document.activeElement.dispatchEvent(copy);
    if(!copy.defaultPrevented)throw Error('Expected an explicit row copy');
    const data=copy.clipboardData;
    return data.getData('text/plain');
  });
  assert.equal(tsv,one.join('\t'));
  await k.press('Escape');
  await drag('.grid-column');await drag('.grid-row');
  const swap=([a,b,...tail])=>[b,a,...tail];
  assert.deepEqual(await row(2),swap(one));assert.deepEqual(await row(1),swap(two));
  await k.press('Escape');
  const saved=p.waitForEvent('download');await q('#save').click();
  const buffer=await readFile(await (await saved).path());
  assert.equal(buffer.toString(),table([header,align,two,one].map(swap)));
  await open('重开.md',buffer,true);
  assert.equal(await q('td code').innerText(),'a|b');
  await q('td').first().click();assert.deepEqual(await row(2),swap(one));assert.deepEqual(await row(1),swap(two));
});
