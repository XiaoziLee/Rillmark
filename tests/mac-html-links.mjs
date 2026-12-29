import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const network=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const nav='<p align="center">\n  <a href="Docs/示例.md"><strong>示例</strong></a>　·　'+
    '<a href="#原理">原理</a>　·　<a href="https://example.org/?x=1&amp;y=2">站点</a>\n</p>';
  const text=nav+'\n\n# 原理\n\n🦀 之后的正文';
  await p.evaluate(text=>loadFile({name:'导航.md',text}),text);
  assert.equal(await q('#paper .static-html strong').textContent(),'示例');
  assert.ok(await q('#paper .static-html p').evaluate(el=>{
    const {left,right}=el.getBoundingClientRect();
    const links=el.querySelectorAll('a');
    return Math.abs(links[0].getBoundingClientRect().left-left-(right-links[2].getBoundingClientRect().right))<2;
  }));
  assert.equal(await q('#paper [data-document]').getAttribute('data-document'),'Docs/示例.md');
  assert.equal(await q('#paper [data-external]').getAttribute('data-external'),'https://example.org/?x=1&y=2');
  assert.equal(await q('#paper a[href]').count(),0);
  const anchor=q('#paper [data-heading]');
  await anchor.click({modifiers:['Meta']});
  assert.equal(await p.evaluate(()=>state.caret),text.indexOf('# 原理'));
  await q('#heading-return').click();
  assert.ok(await anchor.evaluate(el=>el===document.activeElement));
  await anchor.click();
  assert.equal(await f.inputValue(),nav);
  await f.fill(nav.replace('站点','网页'));await k.press('Escape');
  assert.equal(await q('#paper [data-external]').textContent(),'网页');
  await k.press('Meta+z');
  assert.equal(await p.evaluate(()=>serialized()),text);
  assert.deepEqual(network,[]);
});
