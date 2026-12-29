import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';

const special='</title><script>错</script>';
const source='\ufeff---\r\ntitle: 夜航\r\nauthor: 甲\r\ndescription: 全稿摘要\r\nother: 内部编号\r\n---\r\n\r\n# 第一章\r\n\r\n'+
  '字'.repeat(740000)+'\r\n\r\n## 终点';
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(12000);
  await p.evaluate(async data=>webOpen(new File([data],'手稿.md')),source);
  await q('#paper.continuous').waitFor();
  await k.press('Control+End');
  await p.waitForFunction(()=>flow.cursor().page===flow.store.total-1&&!pageBusy);
  const box=q('#html-settings'),control=name=>box.locator('[name='+name+']');
  const settings=async()=>{
    await q('#export').click();await q('#html-options').click();
    await box.waitFor();
  };
  await settings();
  assert.ok(await control('outline').isHidden());
  await control('read').click();
  await p.waitForFunction(()=>document.querySelector('#html-settings [name=heading]').value==='夜航');
  assert.equal(await control('author').inputValue(),'甲');
  await control('heading').fill(special);
  await control('author').fill('甲乙');
  await control('footer').fill('署名 {{author}} | {{title}}');
  await box.locator('.html-template summary').click();
  await control('templateScope').selectOption('styled');
  await control('template-before').fill('<em>{{title}}</em>');
  await control('template-meta').fill('dc.creator = {{author}}');
  await control('theme').selectOption('night');
  await control('local').check();
  await box.locator('.html-yaml summary').click();
  await control('styledYaml').selectOption('append');
  await box.locator('[type=submit]').click();
  assert.equal(await p.evaluate(()=>JSON.stringify(localStorage).includes('全稿摘要')),false);
  const captured=await p.evaluate(async()=>{
    const chunks=['','---\ntit','le: 编辑后的文首\nauthor: 乙\n---\n','unrelated'];
    const store={total:chunks.length,async fetch(i){return [{text:chunks[i]}]}};
    const first=await htmlExportOptions.stream(store,()=>{});
    let cancelled=0;
    await htmlExportOptions.stream(store,()=>{if(++cancelled===2)throw Error('cancel')})
      .then(()=>{throw Error('Missed cancellation')},e=>{if(e.message!=='cancel')throw e});
    return [first.fields.title,first.fields.author,cancelled];
  });
  assert.equal(await p.evaluate(async()=>!!(await htmlExportOptions.stream(flow.store,()=>{},false)).fields.template),false);
  assert.deepEqual(captured,[special+' · 编辑后的文首','甲乙 · 乙',2]);
  const exported=p.waitForEvent('download',{timeout:30000});
  await q('#export').click();await q('#export-stream-html').click();
  await q('#stream-source-continue').click({timeout:25000});
  const html=await readFile(await (await exported).path(),'utf8');
  assert.ok(!html.includes('内部编号')&&!html.includes('<script>'));
  const result=await p.evaluate(source=>{
    const doc=new DOMParser().parseFromString(source,'text/html');
    return [doc.title,doc.querySelector('[name=author]')?.content,
      doc.querySelector('[name=description]')?.content,doc.querySelector('footer')?.textContent,
      doc.querySelector('style').textContent.includes('#202223'),doc.querySelector('h2')?.textContent,
      doc.querySelector('article > header:first-child em')?.textContent,doc.querySelector('meta[name="dc.creator"]')?.content];
  },html);
  assert.deepEqual(result,[special+' · 夜航','甲乙 · 甲','全稿摘要','署名 甲乙 · 甲 | '+special+' · 夜航',true,'终点',special+' · 夜航','甲乙 · 甲']);
  await p.evaluate(()=>loadFile({name:'另一篇.md',text:'# 独立'}));
  await settings();
  assert.equal(await control('heading').inputValue(),'');
  assert.equal(await control('template-before').inputValue(),'');
  assert.equal(await control('template-meta').inputValue(),'');
  assert.equal(await control('theme').inputValue(),'default');
});
console.log('Large-document HTML preferences read the beginning offscreen and isolate private fields');
