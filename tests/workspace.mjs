import {test} from './browser.mjs';
import {mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, basename} from 'node:path';
import assert from 'node:assert/strict';

async function pick(page, selector, directory) {
  const dialog = page.waitForEvent('filechooser');
  await page.locator(selector).click();
  const chooser = await dialog;
  assert.ok(await chooser.element().evaluate(input => input.webkitdirectory));
  await chooser.setFiles(directory);
}

const folder = await mkdtemp(join(tmpdir(), 'rillmark-workspace-'));
try {
  for (const path of ['甲/二级','乙','.内部']) await mkdir(join(folder,path),{recursive:true});
  const malicious = process.platform === 'win32' ? '&lt;img&gt;.md' : '<img src=x onerror=window.bad=1>.md';
  const files = [
    ['甲/二级/同名.MD','# 甲'],['乙/同名.MD','# 乙'],
    ['文章10.txt','十'],['文章2.md','二'],[malicious,'不应读取'],
    ['.内部/隐藏.md','不应读取'],['.隐藏.md','不应读取'],
    ['不要打开.html','不应读取'],['脚本.js','不应读取'],
    ['很大的文本.mkdn',Buffer.alloc(2*1024*1024+1,65)]
  ];
  for (const [name,body] of files) await writeFile(join(folder,name),body);
  await test(async (page,keys,field,q) => {
    await page.evaluate(() => {
      window.reads = [];
      const read = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = function() {
        window.reads.push(this.webkitRelativePath);
        return read.call(this);
      };
    });
    const panel = q('#workspace-panel');
    const query = q('#workspace-filter');
    const item = name => q('#workspace-tree').getByTitle(name,{exact:true});
    await field.fill('保留的草稿内容');
    await field.evaluate(el => el.setSelectionRange(2,5));
    const before = await q('#scroll').boundingBox();
    await pick(page,'#workspace',folder);
    await item('甲').waitFor();
    assert.equal(await q('#workspace-name').textContent(),basename(folder));
    assert.equal(await q('#files button').first().getAttribute('title'),'文件夹');
    assert.equal((await q('#workspace').boundingBox()).width,28);
    assert.ok((await q('#scroll').boundingBox()).x >= (await panel.boundingBox()).width-1);
    assert.ok(await page.evaluate(() => paper.parentNode === scrollPane));
    assert.ok(await item(malicious).isVisible());
    assert.equal(await panel.locator('img,script').count(),0);
    assert.equal(await page.evaluate(() => window.bad),undefined);
    assert.equal(await panel.getByText(/隐藏|不要打开|脚本/).count(),0);
    assert.deepEqual((await q('.workspace-file').allTextContents()).filter(s => s.startsWith('文章')),
      ['文章2.md','文章10.txt']);
    await item('甲').click();
    await keys.press('ArrowRight');
    await keys.press('ArrowRight');
    await item('甲/二级/同名.MD').waitFor();
    await item('甲').click();
    await query.fill('同名.md');
    assert.equal(await q('.workspace-file').count(),2);
    await query.fill('乙/同名');
    assert.equal(await q('.workspace-file').count(),1);
    await keys.press('Escape');
    assert.ok(await item('甲/二级').isHidden());
    assert.ok(await item('乙/同名.MD').isHidden());
    await keys.press('Escape');
    assert.ok(await panel.isHidden());
    assert.deepEqual(await q('#scroll').boundingBox(),before);
    assert.deepEqual(await field.evaluate(el => [el.selectionStart,el.selectionEnd]),[2,5]);
    assert.deepEqual(await page.evaluate(() => window.reads),[]);
    await q('#workspace').click();
    await query.fill('乙/同名');
    await item('乙/同名.MD').click();
    await q('dialog button').first().click();
    await q('dialog').waitFor({state:'detached'});
    assert.equal(await field.inputValue(),'保留的草稿内容');
    assert.equal(await q('.workspace-file[aria-current]').count(),0);
    await item('乙/同名.MD').click();
    await q('dialog button').last().click();
    await q('#paper h1').waitFor();
    assert.equal(await q('#paper h1').textContent(),'乙');
    assert.equal(await item('乙/同名.MD').getAttribute('aria-current'),'page');
    assert.ok((await page.evaluate(() => window.reads)).every(path => path.endsWith('/乙/同名.MD')));
    await query.fill('同名');
    await item('甲/二级/同名.MD').click();
    await page.waitForFunction(() => document.querySelector('#paper h1')?.textContent === '甲');
    assert.equal(await item('乙/同名.MD').getAttribute('aria-current'),null);
    assert.equal(await item('甲/二级/同名.MD').getAttribute('aria-current'),'page');
    await writeFile(join(folder,'刷新.markdown'),'刷新');
    await pick(page,'#workspace-refresh',folder);
    await item('刷新.markdown').waitFor();
    await item('很大的文本.mkdn').click();
    await q('.flow-run').first().waitFor();
    await keys.press('Control+Home');
    assert.equal(await page.evaluate(()=>state.text.length),65536);
    assert((await field.inputValue()).length<=4096);
    await page.evaluate(() => lockPage(true));
    assert.ok(await q('#workspace').isDisabled());
    assert.ok(await panel.evaluate(el => el.inert));
    await page.evaluate(() => lockPage(false));
    await field.fill('连续编辑');
    await item('刷新.markdown').click();
    await q('dialog button').first().click();
    assert.equal(await field.inputValue(),'连续编辑');
  });

  await test(async (page,keys,field,q) => {
    const before = await q('#scroll').boundingBox();
    await pick(page,'#workspace',folder);
    const panel = q('#workspace-panel');
    const box = await panel.boundingBox();
    assert.ok(box.x >= 0 && box.x+box.width <= 360);
    assert.ok(box.y >= (await q('header').boundingBox()).height-1);
    assert.deepEqual(await q('#scroll').boundingBox(),before);
    await q('#workspace-filter').fill('文章');
    await q('.workspace-file').first().click();
    await panel.waitFor({state:'hidden'});
    assert.equal(await q('#paper p').innerText(),'二');
    await q('#workspace').click();
    await page.mouse.click(345,150);
    assert.ok(await panel.isHidden());
  }, {width:360,height:480});
} finally {
  await rm(folder, {recursive:true,force:true});
}
// The native host alone resolves opaque keys and asks before discarding a
// document. Exercise its asynchronous replies without touching user files.
await test(async (page,keys,field,q) => {
  await page.addInitScript(() => {
    window.outbox = [];
    window.ipc = {postMessage(raw) {
      const request = JSON.parse(raw);
      if (['chooseFolder','listFolder','openEntry'].includes(request.op)) window.outbox.push(request);
    }};
  });
  await page.reload();
  await q('body[data-ready]').waitFor();
  const reply = info => page.evaluate(info => rillNative(info),info);
  const expectMessages = async (...messages) => assert.deepEqual(
    await page.evaluate(() => window.outbox.splice(0)),messages);
  const item = name => q('#workspace-tree').getByTitle(name,{exact:true});
  const query = q('#workspace-filter');
  const folder = (name,key,entries,root = false) => ({type:'folder',root,name,key,entries});
  const entry = (name,key,folder = false) => ({name,key,folder});
  const root = folder('工作区','r1',[
    entry('资料','f1',true),entry('同名.md','d1'),entry('<img src=x onerror=window.bad=1>.md','d2')
  ],true);
  await field.fill('未保存的草稿');
  await q('#workspace').click();
  await expectMessages({op:'chooseFolder'});
  await reply(root);
  assert.equal(await q('#workspace-tree img').count(),0);
  assert.equal(await q('.workspace-folder').count(),1);
  await query.fill('尚未加载');
  await expectMessages();
  assert.match(await q('#workspace-note').textContent(),/没有匹配/);
  await query.fill('');
  await item('资料').click();
  await expectMessages({op:'listFolder',key:'f1'});
  await reply(folder('过期','f2',[entry('不匹配.md','d3')]));
  assert.ok(await item('资料/不匹配.md').isHidden());
  await reply(folder('资料','f1',[entry('二级','f2',true)]));
  await item('资料/二级').click();
  await expectMessages({op:'listFolder',key:'f2'});
  await reply({type:'folderError', message:'无法读取文件夹'});
  assert.equal(await q('#toast').textContent(),'无法读取文件夹');
  await item('资料/二级').click();
  await expectMessages({op:'listFolder',key:'f2'});
  await reply(folder('二级','f2',[entry('同名.md','d3')]));
  await item('资料').click();
  await item('资料').click();
  await expectMessages();
  await item('资料/二级/同名.md').click();
  await expectMessages({op:'openEntry',key:'d3'});
  await reply({type:'cancelled'});
  assert.equal(await field.inputValue(),'未保存的草稿');
  assert.equal(await q('.workspace-file[aria-current]').count(),0);
  await item('资料/二级/同名.md').click();
  await expectMessages({op:'openEntry',key:'d3'});
  const opened = {type:'opened',name:'同名.md',text:'正文',large:true,size:170000,page:0,offset:0,next:65536};
  await reply({...opened,entryKey:'d3'});
  await reply({...opened,paged:true,page:1,offset:65536,next:131072});
  await reply({...opened,saved:true});
  assert.equal(await item('资料/二级/同名.md').getAttribute('aria-current'),'page');
  assert.equal(await item('同名.md').getAttribute('aria-current'),null);
  await query.fill('资料/二级/同名');
  assert.equal(await q('.workspace-file').count(),1);
  await q('#workspace-choose').click();
  await expectMessages({op:'chooseFolder'});
  await reply({type:'cancelled'});
  assert.ok(await item('资料/二级/同名.md').isVisible());
  await q('#workspace-refresh').click();
  await expectMessages({op:'listFolder',key:'r1'});
  const entries = Array.from({length:240},(_,i) => entry('新文档' + i + '.md','t' + i));
  await reply({...root, entries, truncated:true});
  assert.equal(await q('.workspace-file').count(),200);
  assert.match(await q('#workspace-note').textContent(),/5,000/);
  await q('#workspace-tree').getByText('显示更多',{exact:false}).click();
  assert.equal(await q('.workspace-file').count(),240);
  await query.fill('新文档239');
  await item('新文档239.md').click();
  await expectMessages({op:'openEntry',key:'t239'});
  await reply({type:'opened',entryKey:'t239',name:'新文档239.md',text:'# 已打开'});
  assert.equal(await q('#paper h1').textContent(),'已打开');
  await q('#workspace-choose').click();
  await expectMessages({op:'chooseFolder'});
  await reply({type:'folderError',message:'文件夹不可访问'});
  assert.equal(await q('.workspace-file').count(),0);
  assert.equal(await q('#paper h1').textContent(),'已打开');
});
console.log('Folder selection, lazy reads, filenames, dirty prompts, responsive sidebar and native IPC OK');
