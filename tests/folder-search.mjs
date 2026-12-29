import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mkdir,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const selection=f=>f.evaluate(n=>n.value.slice(n.selectionStart,n.selectionEnd));
const folder=await mkdtemp(join(tmpdir(),'rill-search-'));
try{
  await mkdir(join(folder,'子目录'));
  await writeFile(join(folder,'说明.md'),'\ufeff# 说明\r\n\r\n🌍 Needle 示例\r\n');
  const before='行文 1234\n\n'.repeat(5000);
  const pad='x'.repeat(65534-Buffer.byteLength(before));
  await writeFile(join(folder,'子目录','长文.md'),before+pad+'NEEDLE 隔行\n\n'+'正文文字\n\n'.repeat(165000));
  await writeFile(join(folder,'忽略.json'),'Needle');
  await test(async(p,k,f,q)=>{
    const event=p.waitForEvent('filechooser');
    await q('#workspace').click();await (await event).setFiles(folder);
    await q('#workspace-search').click();
    const search=q('#folder-search input');
    await search.fill('needle');
    const first=q('#folder-search [role=option]').first();
    await p.waitForFunction(()=>document.querySelectorAll('#folder-search mark').length===2);
    assert.deepEqual(await q('#folder-search mark').allTextContents(),['Needle','NEEDLE']);
    await q('#folder-case').click();
    await search.fill('Needle');
    await first.waitFor();
    assert.equal(await first.locator('small').textContent(),'说明.md');
    await k.press('Enter');await p.waitForFunction(()=>document.title.includes('说明.md'));await f.waitFor();
    assert.equal(await selection(f),'Needle');
    await k.insertText('草稿');
    const again=async word=>{
      await k.press('Control+Shift+f');
      await search.fill(word);await first.waitFor();
    };
    await again('草稿');
    await k.press('Enter');
    assert.equal(await selection(f),'草稿');
    await again('NEEDLE');
    assert.equal(await first.locator('small').textContent(),'子目录/长文.md');
    await first.click();
    await q('dialog button').getByText('取消').click();
    assert.match(await f.inputValue(),/草稿/);
    await again('NEEDLE');await first.click();
    await q('dialog button').getByText('放弃更改').click();
    await p.waitForFunction(()=>{const el=document.querySelector('textarea');return el?.value.slice(el.selectionStart,el.selectionEnd)==='NEEDLE'});
    await k.insertText('跨界新词');
    await again('跨界新词');await k.press('Enter');
    await p.waitForFunction(()=>{const el=document.querySelector('textarea');return el?.value.slice(el.selectionStart,el.selectionEnd)==='跨界新词'});
    await k.press('Control+z');
    assert.match(await f.inputValue(),/NEEDLE/);
    await k.press('Control+Shift+f');
    await search.fill('正文');
    await p.waitForFunction(()=>document.querySelectorAll('#folder-search mark').length===32);
    assert.match(await q('#folder-search output').textContent(),/部分/);
    await k.press('Escape');
    assert.equal(await q('#folder-search').count(),0);
    assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
  },{width:390,height:700});
}finally{await rm(folder,{recursive:true,force:true})}

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.outbox=[];window.ipc={postMessage:s=>outbox.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(o=>rillNative(o),info);
  await q('#workspace').click();
  await reply({type:'folder',root:true,name:'书',key:'root',entries:[{name:'下一章.md',key:'f1',folder:false}]});
  await k.press('Control+Shift+f');
  const input=q('#folder-search input');
  await input.fill('取消');
  await p.waitForFunction(()=>outbox.some(r=>r.op==='searchEntry'));
  await input.fill('背景');
  await p.waitForFunction(()=>outbox.filter(r=>r.op==='searchEntry').length===2);
  const [old,current]=await p.evaluate(()=>outbox.filter(r=>r.op==='searchEntry'));
  assert.equal(current.key,'f1');
  assert.ok(await p.evaluate(()=>outbox.some(r=>r.op==='stopEntrySearch')));
  const hit={page:0,start:3,endPage:0,end:5,before:'A🌏',matched:'背景',after:'<img src=x>'};
  await reply({type:'entryMatches',id:old.id,hits:[hit]});
  assert.equal(await q('#folder-search mark').count(),0);
  await reply({type:'entryMatches',id:current.id,hits:[hit]});
  assert.equal(await q('#folder-search mark').textContent(),'背景');
  assert.equal(await q('#folder-search img').count(),0);
  await k.press('Enter');
  assert.ok(await p.evaluate(()=>outbox.some(r=>r.op==='openEntry'&&r.key==='f1')));
  await reply({type:'opened',documentId:2,entryKey:'f1',name:'下一章.md',text:'A🌏背景'});
  assert.equal(await selection(f),'背景');
})
