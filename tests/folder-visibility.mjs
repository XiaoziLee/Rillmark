import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const folder=await mkdtemp(join(tmpdir(),'rill-visibility-'));
try{
  const names=['资料/图1.md','资料/正文.md','资料/旧版/过时.md','笔记.txt','正文.md','临时.md'];
  await mkdir(join(folder,'资料/旧版'),{recursive:true});
  for(const name of names)await writeFile(join(folder,name),'星空');
  await test(async(p,k,f,q)=>{
    const open=async()=>{
      const pick=p.waitForEvent('filechooser');
      await q('#workspace').click();await (await pick).setFiles(folder);
      await q('#workspace-tree button').first().waitFor();
    };
    const choices=q('#workspace-exclude'),box=q('#folder-visibility');
    const field=box.locator('textarea'),save=box.getByText('应用',{exact:true});
    const list=()=>q('#workspace-modes button').last().click();
    const names=()=>q('.workspace-file').evaluateAll(items=>items.map(x=>x.title).sort());
    await open();
    await choices.click();await field.fill('a**b');await save.click();
    assert.match(await box.locator('output').textContent(),/单独/);
    await field.fill('旧版/\n资料/**/图?.md\n临时.md');
    await box.locator('input').check();await save.click();
    await q('.workspace-folder').click();
    assert.equal(await q('.workspace-folder').count(),1);
    const expected=['正文.md','资料/正文.md'].sort();
    assert.deepEqual(await names(),expected);
    await list();assert.deepEqual(await names(),expected);
    await q('#workspace-quick').click();
    await p.waitForFunction(()=>document.querySelectorAll('#quick-open [role=option]').length===2);
    await k.press('Escape');
    await q('#workspace-search').click();await q('#folder-search input').fill('星空');
    await p.waitForFunction(()=>document.querySelector('#folder-search output')?.textContent.startsWith('2 个文稿'));
    assert.equal(await q('#folder-search mark').count(),2);
    await k.press('Escape');await p.reload();await q('body[data-ready]').waitFor();await open();await list();
    assert.deepEqual(await names(),expected);
    await choices.click();await box.getByText('清空',{exact:true}).click();await k.press('Escape');
    assert.deepEqual(await names(),expected);
    await choices.click();await box.getByText('清空',{exact:true}).click();await save.click();
    assert.equal((await names()).length,6);
    assert.equal(await choices.getAttribute('aria-pressed'),'false');
  });
}finally{await rm(folder,{recursive:true,force:true})}
