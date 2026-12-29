import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(20000);
  await p.evaluate(async()=>{
    const file=new File(['# 首章\n\n',
      ('<!-- '+'a'.repeat(32760)+' -->\n\n').repeat(65),
      '## **同名**\n\n'.repeat(12000),'引用脚注[^x]\n\n[^x]: 内容\n\n末段'],'长书.md');
    await webOpen(file);
  });
  await k.press('Control+End');
  await p.waitForFunction(()=>active?.field?.value==='末段');
  await k.insertText('已改');
  let download;
  p.on('download',item=>{download=item});
  await q('#export').click();
  await q('#export-plain').click();
  await q('#stream-export-progress').waitFor({state:'detached',timeout:35000});
  const state=await p.evaluate(()=>({message:document.querySelector('#toast').textContent,
    intact:dirty&&pageEdits.size>0&&!pageBusy}));
  assert.ok(!/失败|无法|超过/.test(state.message),state.message);
  assert.ok(state.intact);
  download??=await p.waitForEvent('download');
  const html=await readFile(await download.path(),'utf8');
  const ids=Array.from(html.matchAll(/<h[1-6] id="rm-section-(\d+)">/g),m=>+m[1]);
  assert.equal(ids.length,12001);
  assert.ok(ids.every((n,i)=>n===i+1));
  assert.match(html,/<h2 id="rm-section-12001"><strong>同名<\/strong><\/h2>/);
  assert.match(html,/<a[^>]+href="#rm-note-1"/);
  assert.match(html,/<p>末段已改<\/p>\s*<\/article><\/body><\/html>$/);
  assert.doesNotMatch(html,/<style|data-heading=|rm-outline|<script/);
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  // A link to a distant heading can be resolved only after scanning the
  // reference definitions. Never downgrade such a link to plain text.
  const errors=await p.evaluate(()=>{
    const title='A'.repeat(1024*1024+1);
    const truncated=()=>{
      const table=streamExportOutline('off',{},null,true);
      table.defer(title,0);
      table.prepare(()=>{throw Error('不应保留超长标题')});
      return table;
    };
    const linked=document.createElement('div');
    linked.innerHTML='<a data-heading="target">跳转</a>';
    const fail=run=>{try{run();return ''}catch(e){return e.message}};
    return [
      fail(()=>streamExportOutline('off',{}).defer(title,0)),
      fail(()=>truncated().resolve(linked)),
      fail(()=>truncated().project('[toc]',{kind:'paragraph',start:0,end:5,html:'<p>[toc]</p>'})),
      fail(()=>truncated().finish()),
      fail(()=>{
        const table=streamExportOutline('off',{},null,true);
        table.requireIndex();table.defer(title,0);
      })
    ];
  });
  assert.match(errors[3],/标题发生变化/);
  for(const i of [0,1,2,4])assert.match(errors[i],/12,000/);
});
console.log('Plain long HTML can stream unindexed headings while still rejecting incomplete link catalogs');
