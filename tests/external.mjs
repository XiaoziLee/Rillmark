import assert from 'node:assert/strict';
import {test} from './browser.mjs';
const source='[带标题](https://example.invalid/a?x=1&y=2 "说明") 与 https://example.invalid/例子。 [别名] [错误](javascript:alert) [隐藏](http://a@b.invalid)\n\n[别名]: https://example.invalid/three';
for(const desktop of [false,true])await test(async(p,k,f,q)=>{
  const contacts=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))contacts.push(r.url())});
  await p.addInitScript(desktop=>{
    window.opened=[];
    window.open=(...args)=>opened.push(args);
    if(desktop)window.ipc={postMessage:m=>{
      const {op,url}=JSON.parse(m);if(op==='openExternal')opened.push([url]);
    }};
  },desktop);
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(text=>loadFile({name:'链接.md',text}),source);
  const links=q('#paper a[data-external]'),dialog=q('#web-action');
  assert.equal(await links.count(),3);
  assert.equal(await q('#paper a[href]').count(),0);
  await links.first().click();assert.equal(await f.inputValue(),source.split('\n')[0]);
  await k.press('Escape');
  await links.nth(1).dispatchEvent('click',{ctrlKey:true});
  assert.equal(await dialog.locator('p').textContent(),'example.invalid');
  await k.press('Escape');
  assert.deepEqual(await p.evaluate(()=>opened),[]);
  await links.first().click({modifiers:['Meta']});
  await q('#web-accept').click();
  const link='https://example.invalid/a?x=1&y=2';
  assert.deepEqual(await p.evaluate(()=>opened),[desktop?[link]:[link,'_blank','noopener,noreferrer']]);
  await links.last().press('Enter');
  assert.match(await dialog.locator('code').textContent(),/\/three$/);
  await p.evaluate(()=>loadFile({text:'下一篇',name:'另一篇.md'}));
  assert.ok(await dialog.isHidden());
  const copy=await p.evaluate(text=>copyRepresentations(text).html,source);
  assert.match(copy,/href="https:\/\/example\.invalid\/a\?x=1&amp;y=2"/);
  assert.doesNotMatch(copy,/data-external|href="javascript:|href="http:\/\/a@/);
  assert.deepEqual(contacts,[]);
});
