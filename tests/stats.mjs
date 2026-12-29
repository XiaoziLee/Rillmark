import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await k.insertText('中文 **Rust** 与 Web 🪐');
  await p.waitForFunction(()=>document.querySelector('#count').textContent==='5 字');
  await f.evaluate(t=>t.setSelectionRange(0,2));
  await p.waitForFunction(()=>document.querySelector('#count').textContent==='选中 2 字');
  assert.match(await q('#count').getAttribute('title'),/2 个源码字符/);
});
await test(async(p,k,f,q)=>{
  const text = '\uFEFF'+'a'.repeat(65532)+'bc\r\n'+'B'.repeat(2*1024*1024)+'\n末尾';
  const pick = p.waitForEvent('filechooser');
  await q('#open').click();
  await (await pick).setFiles({name:'统计.md',mimeType:'text/markdown',buffer:Buffer.from(text)});
  await q('#paper.continuous').waitFor();
  await q('#count').click();
  assert.match(await q('#stats-position').textContent(),/第 1 行/);
  assert.match(await q('#stats-summary').textContent(),/按需统计/);
  const scan = async () => {
    await q('#stats-scan').click();
    await q('#stats-scan').waitFor({state:'hidden'});
    return q('#stats-summary').textContent();
  };
  const summary = await scan();
  assert.match(summary,/源码字数 4\n.*3 行 · 约 1 分钟/);
  assert.ok(summary.includes((text.length-2).toLocaleString('zh-CN')+' 个源码字符'));
  await k.press('Escape');
  await k.press('Control+Home');
  await f.waitFor();
  await k.insertText('起始\n');
  await q('#count').click();
  assert.match(await q('#stats-position').textContent(),/第 2 行/);
  assert.match(await scan(),/源码字数 6\n.*4 行/);
  await k.press('Escape');
  await q('#count').click();
  assert.ok(await q('#stats-scan').isHidden());
  assert.match(await q('#stats-summary').textContent(),/源码字数 6/);
});
async function go(page, keys, q, number) {
  await keys.press('Control+l');
  const input=q('#line-number');
  await input.fill(String(number));
  await input.press('Enter');
}
async function at(page, expected) {
  await page.waitForFunction(text => {
    const field = document.querySelector('#paper textarea:focus');
    return field && field.value.slice(field.selectionStart).startsWith(text);
  },expected);
}
await test(async(p,k,f,q)=>{
  await f.fill('第一行\n第二行\n🧪第三行');
  await go(p,k,q,3);
  await at(p,'🧪第三行');
  await go(p,k,q,4);
  await p.waitForFunction(()=>document.querySelector('#stats-panel [role=status]')?.textContent.includes('只有 3 行'));
  await q('#line-number').fill('0');
  await q('#go-line').click();
  assert.match(await q('#stats-panel [role=status]').textContent(),/大于零/);
  await k.press('Escape');
  await at(p,'🧪第三行');
});
await test(async(p,k,f,q)=>{
  const source = '\uFEFF'+'a'.repeat(65531)+'\r\n第二行\n'+'B'.repeat(2*1024*1024)+'\r末章';
  const pick=p.waitForEvent('filechooser');
  await q('#open').click();
  await (await pick).setFiles({name:'定位.md',mimeType:'text/markdown',buffer:Buffer.from(source)});
  await q('#paper.continuous').waitFor();
  await go(p,k,q,2);
  await at(p,'第二行');
  await go(p,k,q,4);
  await at(p,'末章');
  await p.waitForFunction(()=>document.querySelector('#count').textContent.includes('第 4 行'));
  await go(p,k,q,1);
  await at(p,'aaa');
  await k.insertText('新增\n');
  await go(p,k,q,5);
  await at(p,'末章');
  await p.waitForFunction(()=>document.querySelector('#count').textContent.includes('第 5 行'));
  await go(p,k,q,6);
  await p.waitForFunction(()=>document.querySelector('#stats-panel [role=status]')?.textContent.includes('只有 5 行'));
});
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.requests=[];
    window.ipc={postMessage:s=>requests.push(JSON.parse(s))};
  });
  await p.reload();
  await p.waitForSelector('body[data-ready]');
  const reply = info => p.evaluate(info=>rillNative(info),info);
  const requests = () => p.evaluate(()=>window.requests.filter(r=>r.op==='readMetrics'));
  await reply({type:'opened',large:true,documentId:2,name:'本机.md',size:65536*300,
    offset:0,next:65536,page:0,text:'标题\n第二行\n\n'+'段落\n\n'.repeat(6500)});
  assert.equal((await requests()).length,0);
  await go(p,k,q,2);
  const [req] = await requests();
  assert.deepEqual([req.first,req.count,req.linesOnly,req.documentId],[0,4,true,2]);
  await reply({type:'metricsData',id:req.id,documentId:2,pages:[1,2,3,4].map(i=>({breaks:i*12000}))});
  await at(p,'第二行');
  await go(p,k,q,2);
  await at(p,'第二行');
  assert.equal((await requests()).length,1);
});
console.log('Source metrics, cached jump-to-line, exact CRLF anchor, native IPC and unsaved edits OK');
