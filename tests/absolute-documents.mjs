import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
const first='file:///Users/笔记/第二%20稿.md#复习-1';
const text='[文件]('+first+') · [盘符](C:/Docs/Hello.md) · [路径](</tmp/资料 一.md#节>)\n\n'+
  '[无效](file://server/f.md) · [不越界](//server/other.md) · [图](/tmp/a.png)\n\n## 复习\n\n## 复习';
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'起点.md',text}),text);
  assert.equal(await q('#paper a[role=link]').count(),0);
  assert.equal(await q('#paper a[href]').count(),0);
  const downloading=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await downloading).path(),'utf8');
  assert.doesNotMatch(html,/data-document|第二%20稿|C:\/Docs|\/tmp\/资料/);
  await p.addInitScript(()=>{
    window.outgoing=[];
    window.ipc={postMessage:s=>outgoing.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=data=>p.evaluate(data=>rillNative(data),data);
  await reply({type:'opened',name:'起点.md',documentId:6,text});
  const requests=()=>p.evaluate(()=>outgoing.filter(m=>m.op==='openLink'));
  const links=q('#paper a[data-document][role=link]');
  assert.equal(await links.count(),3);
  assert.deepEqual(await requests(),[]);
  await links.first().evaluate(a=>a.click());
  assert.deepEqual(await requests(),[]);
  await p.evaluate(()=>{
    draw(state.text.lastIndexOf('## 复习')+3);
    active.field.setSelectionRange(3,5);
    markCaret();
  });
  await links.first().click();
  assert.deepEqual(await requests(),[{op:'openLink',destination:first,documentId:6}]);
  await reply({type:'cancelled'});
  assert.deepEqual(await p.evaluate(()=>[state.text,switching]),[text,false]);
  assert.deepEqual(await p.evaluate(()=>[selection(),state.caret]),[[3,5],text.lastIndexOf('## 复习')+3]);
  await links.nth(1).press('Enter');
  await reply({type:'linkedHeading',fragment:'复习-1'});
  assert.equal(await p.evaluate(()=>state.caret),text.lastIndexOf('## 复习'));
  await links.nth(2).click();
  assert.equal((await requests()).at(-1).destination,'/tmp/资料 一.md#节');
  await reply({type:'openingFile',id:8});
  await reply({type:'opened',documentId:7,name:'资料 一.md',text:'# 题\n\n## 节\n\n内容',linkedHeading:'节'});
  assert.deepEqual(await p.evaluate(()=>[state.caret,state.name,document.body.inert]),[5,'资料 一.md',false]);
});
console.log('Inert path and file links, native confirmation routing, same-document and cross-document headings OK');
