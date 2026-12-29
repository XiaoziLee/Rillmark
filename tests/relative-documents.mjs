import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from './browser.mjs';

const folder=await mkdtemp(join(tmpdir(),'rillmark-documents-'));
const home='草稿🙂\n\n[短名](同名) [文档](../'+encodeURIComponent('材料')+'/'+
  encodeURIComponent('中文 笔记')+'.md#'+encodeURIComponent('标题')+'-1 "附录") '+
  '[自己](./首页.md#开头) [越界](../../x.md) [缺失](不存在.md) [重名](双份) [远方](远方.md#远方-1)\n\n'+
  '[外站](https://example.org/x.md) [绝对](/tmp/x.md) [协议](file:///tmp/x.md) '+
  '[编码协议](https%3A%2F%2Fx.md) [编码上级](%2e%2e/x.md) [分隔](..%2Fx.md) [错误](%GG.md)\n\n# 开头';
const other='# 标题\r\n\r\n'+('这是一段正文。\r\n\r\n'.repeat(35))+'## 标题\r\n\r\n[返回](../章节/首页.md)';
try {
  for (const name of ['章节','材料']) await mkdir(join(folder,name));
  for (const [name,text] of [
    ['章节/首页.md',home],['章节/同名.md','# 章节同名'],['同名.md','# 根目录同名'],
    ['章节/双份.md','一'],['章节/双份.txt','二'],['材料/中文 笔记.MD',other],
    ['章节/远方.md','# 远方\n\n'+'前段\n\n'.repeat(28000)+'## 远方\n\n'+'更多正文\n\n'.repeat(170000)]
  ]) await writeFile(join(folder,name),text);
  await test(async (page,keys,field,q)=>{
    const network=[];
    page.on('request',r=>{if (/^https?:/.test(r.url())) network.push(r.url());});
    const pick=page.waitForEvent('filechooser');
    await q('#workspace').click();
    await (await pick).setFiles(folder);
    const item=name=>q('#workspace-tree').getByTitle(name,{exact:true});
    await item('章节').click();
    await item('章节/首页.md').click();
    const link=name=>q('#paper').getByRole('link',{name,exact:true});
    await link('文档').waitFor();
    assert.equal(await link('文档').getAttribute('title'),'附录');
    assert.equal(await q('#paper a[data-document][role=link]').count(),7);
    assert.equal(await q('#paper a[data-external][role=link]').count(),1);
    assert.equal(await q('#paper a[href]').count(),0);
    await q('#paper a').filter({hasText:'外站'}).click();
    assert.match(await field.inputValue(),/https:\/\/example\.org/);
    await field.press('Escape');
    for (const [name,message] of [['越界',/超出/],['重名',/重名/],['缺失',/找不到/]]) {
      await link(name).click();
      assert.match(await q('#toast').textContent(),message);
      assert.equal(await page.evaluate(()=>state.text),home);
    }
    await link('自己').press('Enter');
    assert.equal(await page.evaluate(()=>state.caret),home.indexOf('# 开头'));
    await q('#heading-return').click();
    assert.ok(await link('自己').evaluate(el=>el===document.activeElement));
    const download=page.waitForEvent('download');
    await q('#export').click();
    await q('#export-html').click();
    const html=await readFile(await (await download).path(),'utf8');
    assert.equal(await page.evaluate(source=>new DOMParser().parseFromString(source,'text/html')
      .querySelectorAll('a[href],a[data-document],a[data-external]').length,html),0);
    await q('#paper .paragraph').first().click();
    await field.fill('保留草稿');
    await link('文档').click();
    await q('dialog button').first().click();
    await q('dialog').waitFor({state:'detached'});
    assert.equal(await field.inputValue(),'保留草稿');
    assert.equal(await item('章节/首页.md').getAttribute('aria-current'),'page');
    await link('文档').press('Enter');
    await q('dialog button').last().click();
    await page.waitForFunction(()=>document.activeElement?.classList.contains('heading'));
    assert.equal(await page.evaluate(()=>state.caret),other.replaceAll('\r','').lastIndexOf('## 标题'));
    assert.ok(await q('#heading-return').isHidden());
    await link('返回').click();
    await link('短名').click();
    await q('#paper h1').filter({hasText:'章节同名'}).waitFor();
    assert.equal(await q('#paper h1').textContent(),'章节同名');
    await item('章节/首页.md').click();
    await link('远方').click();
    await page.waitForFunction(()=>state.large&&document.activeElement?.classList.contains('heading'));
    assert.ok(await page.evaluate(()=>state.text.startsWith('## 远方',state.caret)));
    assert.deepEqual(network,[]);
  });
} finally {
  await rm(folder,{recursive:true,force:true});
}

await test(async (page,keys,field,q)=>{
  await page.addInitScript(()=>{
    window.outbox=[];
    window.ipc={postMessage:s=>{
      const r=JSON.parse(s);
      if (['chooseFolder','listFolder','openEntry'].includes(r.op)) outbox.push(r);
    }};
  });
  await page.reload();
  await q('body[data-ready]').waitFor();
  const reply=info=>page.evaluate(o=>rillNative(o),info);
  const requests=()=>page.evaluate(()=>outbox.splice(0));
  await q('#workspace').click();
  await reply({type:'folder',root:true,name:'文档',key:'root',entries:[
    {name:'源.md',key:'origin',folder:false},{name:'目标',key:'opaque-dir',folder:true},
    {name:'无关',key:'skip',folder:true}
  ]});
  await q('#workspace-tree').getByTitle('源.md',{exact:true}).click();
  const text='[目标](目标/第二.md#标题) [越界](../其他.md)';
  await reply({type:'opened',entryKey:'origin',name:'源.md',text});
  await requests();
  const link=name=>q('#paper').getByRole('link',{name,exact:true});
  await link('越界').click();
  assert.deepEqual(await requests(),[]);
  await link('目标').click();
  assert.deepEqual(await requests(),[{op:'listFolder',key:'opaque-dir'}]);
  await reply({type:'folder',root:false,key:'opaque-dir',entries:[
    {name:'第二.md',key:'opaque-file',folder:false}
  ]});
  await page.waitForFunction(()=>outbox.some(r=>r.op==='openEntry'));
  assert.deepEqual(await requests(),[{op:'openEntry',key:'opaque-file'}]);
  await reply({type:'cancelled'});
  assert.equal(await page.evaluate(()=>state.text),text);
  await link('目标').click();
  assert.deepEqual(await requests(),[{op:'openEntry',key:'opaque-file'}]);
  await reply({type:'opened',entryKey:'opaque-file',name:'第二.md',text:'正文\n\n# 标题'});
  assert.equal(await page.evaluate(()=>state.caret),4);
  assert.equal(await page.evaluate(()=>document.activeElement.textContent.trim()),'标题');
});

console.log('Workspace Markdown links, encoded names, lazy opaque paths, heading fragments and save guards OK');
