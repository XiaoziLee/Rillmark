import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

const first='导语🙂\n\n';
const links='[开头](#%E5%BC%80%E5%A7%8B) 和 [第二处](#章节-A-1) [不存在](#missing)\n\n';
const headings='# 开始\n\n## 章节 **A**\n\n'+('正文\n\n'.repeat(30))+'## 章节 A\n\n';
const foreign='[外部](https://example.org/#start) [其他](a.md#start) [无效](javascript:alert)\n\n';

await test(async (page,keys,field,q)=>{
  const network=[];
  page.on('request',r=>{if (/^https?:/.test(r.url())) network.push(r.url());});
  const text=first+links+foreign+headings;
  await page.evaluate(text=>loadFile({name:'同文档.md',text}),text);
  const jump=q('#paper a[data-heading]'),back=q('#heading-return');
  assert.equal(await jump.count(),3);
  assert.equal(await q('#paper a[href]').count(),0);
  await jump.first().press('Enter');
  assert.equal(await page.evaluate(()=>state.caret),text.indexOf('# 开始'));
  await keys.press('Alt+ArrowLeft');
  assert.ok(await jump.first().evaluate(el=>el===document.activeElement));
  await q('#paper .paragraph').first().click();
  await field.fill('引言🙂 扩充');
  await jump.nth(1).click();
  const edited=text.replace('导语🙂','引言🙂 扩充');
  assert.equal(await page.evaluate(()=>state.caret),edited.lastIndexOf('## 章节 A'));
  await back.click();
  assert.ok(await jump.nth(1).evaluate(el=>el===document.activeElement));
  assert.equal(await page.evaluate(()=>state.text),edited);
  assert.ok(!(await back.isVisible()));
  await jump.nth(2).click();
  assert.match(await q('#toast').textContent(),/没有找到/);
  await q('#paper a:not([data-heading])').first().click();
  assert.equal(await field.inputValue(),foreign.trim());
  await field.press('Escape');
  assert.equal(await page.evaluate(()=>location.hash),'');
  assert.deepEqual(network,[]);
});

for (const large of [false,true]) await test(async (page,keys,field,q)=>{
  await page.evaluate(async ({first,links,headings,large})=>{
    const gap='段落🙂\r\n\r\n'.repeat(large?18500:4500);
    const tail=large?'更多正文\n\n'.repeat(180000):'';
    await webOpen(new File(['\ufeff',first,links,'~~~\n## 章节 A\n~~~\n\n',gap,headings,tail],'标题跳转.md'));
    window.anchorReads=[];
    if (large) {
      const read=flow.store.fetch;
      flow.store.fetch=(i,n)=>{window.anchorReads.push(i+n);return read(i,n);};
    }
  },{first,links,headings,large});
  const jump=q('#paper a[data-heading]');
  await jump.nth(1).click();
  await page.waitForFunction(()=>document.activeElement?.classList.contains('heading'));
  assert.equal(await page.evaluate(()=>state.text.slice(state.caret,state.caret+7)),'## 章节 A');
  assert.ok(await page.evaluate(()=>window.anchorReads.every(n=>n<15)));
  await q('#heading-return').click();
  await page.waitForFunction(()=>document.activeElement?.matches('a[data-heading]'));
  assert.ok(await jump.nth(1).evaluate(el=>el===document.activeElement));
  assert.ok(await page.evaluate(()=>!dirty));
});

await test(async (page,keys,field,q)=>{
  for (const marker of ['','[toc]\n\n']) {
    const text=marker+links+foreign+headings;
    await page.evaluate(text=>loadFile({name:'锚点导出.md',text}),text);
    for (const format of ['#export-html','#export-plain']) {
      const saved=page.waitForEvent('download');
      await q('#export').click();
      await q(format).click();
      const html=await readFile(await (await saved).path(),'utf8');
      const result=await page.evaluate(html=>{
        const doc=new DOMParser().parseFromString(html,'text/html');
        const ids=Array.from(doc.querySelectorAll('[id]'),el=>el.id);
        return {
          unique:new Set(ids).size===ids.length,
          unsafe:doc.querySelectorAll('script,[data-heading],[href]:not([href^="#rm-section-"])').length,
          links:Array.from(doc.querySelectorAll('p a[href]'),el=>el.getAttribute('href')),
          missing:Array.from(doc.querySelectorAll('[href]')).some(a=>!doc.getElementById(a.hash.slice(1)))
        };
      },html);
      assert.deepEqual(result,{unique:true,unsafe:0,links:['#rm-section-1','#rm-section-3'],missing:false});
    }
  }
});

console.log('Heading fragments, duplicate suffixes, encoded titles, lazy navigation, return and safe exports OK');

await test(async(p,k,f,q)=>{
  const text='导语\n\n[甲](#主题) [乙](#主题-1) [丙](#主题-2) [丁](#主题-3) [戊](#主题-2-1)\n\n'+
    ['主题','主题-2','主题','主题','主题-2'].map(t=>'# '+t+'\n\n').join('');
  await p.evaluate(text=>loadFile({name:'重复标题.md',text}),text);
  const index=[0,2,1,3,4];
  for(const [i,n] of index.entries()){
    await q('#paper a[data-heading]').nth(i).click();
    assert.equal(await q('#paper h1').nth(n).evaluate(el=>el.closest('section')===document.activeElement),true);
    await k.press('Alt+ArrowLeft');
    assert.ok(await q('#paper a[data-heading]').nth(i).evaluate(el=>el===document.activeElement));
  }
  const saved=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await saved).path(),'utf8');
  const actual=await p.evaluate(html=>{
    const doc=new DOMParser().parseFromString(html,'text/html');
    const headings=[...doc.querySelectorAll('h1')];
    return [...doc.querySelectorAll('p a[href]')].map(link=>headings.indexOf(doc.getElementById(link.hash.slice(1))));
  },html);
  assert.deepEqual(actual,index);
});
