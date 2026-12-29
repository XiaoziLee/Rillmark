import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

const data='---\ntitle: YAML 标题\nauthor: YAML 姓名\n---\n\n[toc]\n\n# 开篇\n\n[回到开篇](#开篇)\n\n## 细节';
const author='</em><img src="https://invalid.example/path">{{title}}';
const before='<strong>{{title}}</strong> · <em>{{author}}</em>\n<code>&lt;示例&gt; &amp; {{currentFileFullName}}</code>';
const after='<small><mark>结尾</mark><br/>{{currentFileName}}<sup>1</sup></small>';
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(10000);
  const requests=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});
  const box=q('#html-settings'),field=id=>box.locator('[name="'+id+'"]');
  const edit=async()=>{await q('#export').click();await q('#html-options').click()};
  const apply=()=>box.locator('[type=submit]').click();
  const download=async styled=>{
    const file=p.waitForEvent('download');
    await q('#export').click();await q(styled?'#export-html':'#export-plain').click();
    return readFile(await (await file).path(),'utf8');
  };
  const open=()=>p.evaluate(text=>loadFile({name:'年记.草稿.md',text}),data);
  await open();
  const pristine=await download(false);
  await edit();
  await field('heading').fill('手填标题');
  await field('author').fill(author);
  await field('footer').fill('手填页末');
  await field('outline').check();
  await box.locator('.html-extras summary').click();
  await field('header').fill('<i>手填页首</i>');
  await box.locator('.html-yaml summary').click();
  await field('styledYaml').selectOption('replace');
  await box.locator('.html-template summary').click();
  assert.ok(await box.evaluate(node=>node.scrollWidth<=node.clientWidth));
  const lead=field('template-before'),end=field('template-after');
  for(const value of ['<script>1</script>','<a href="https://invalid.example">1</a>','<img onerror=alert(1)>',
    '<strong class="a">a</strong>','<i><b></i></b>','<kbd>','</em>','<b>'.repeat(9),'<br>'.repeat(129)]){
    await lead.fill(value);
    await field('applyAndExport').click();
    assert.ok(await box.isVisible());
    assert.match(await box.locator('.html-template [role=alert]').textContent(),/页首模板/);
    assert.ok(await lead.evaluate(el=>{
      const dialog=el.closest('dialog').getBoundingClientRect();
      const error=el.closest('details').querySelector('[role=alert]');
      return document.activeElement===el&&error.getBoundingClientRect().bottom<=dialog.bottom+1&&
        el.getBoundingClientRect().top>=dialog.top-1&&el.getAttribute('aria-invalid')==='true'&&
        el.getAttribute('aria-describedby')===error.id;
    }));
  }
  await lead.fill(before);
  assert.equal(await lead.getAttribute('aria-invalid'),null);
  assert.equal(await box.locator('.html-template [role=alert]').textContent(),'');
  await end.fill(after);await apply();
  assert.doesNotMatch(await p.evaluate(()=>JSON.stringify(localStorage)),/手填|示例|结尾|invalid\.example/);
  for(const styled of [false,true]){
    const ordinary=await download(styled);
    const stream=await p.evaluate(async({styled,text})=>{
      let output='';
      const writer=streamHtml('年记.草稿',styled?'':null,chunk=>output+=chunk,false,()=>{},true);
      const part={text,first:true};
      writer.inspect(part);writer.prepare();
      await writer.header(await htmlExportOptions.stream({total:1,fetch:async()=>[{text}]},()=>{},styled));
      await writer.project(part);await writer.footer();
      return output;
    },{styled,text:data});
    for(const html of [ordinary,stream]){
      const result=await p.evaluate(html=>{
        const doc=new DOMParser().parseFromString(html,'text/html');
        const article=doc.querySelector('article');
        const first=article.firstElementChild,last=article.lastElementChild;
        return {title:first.querySelector('strong').textContent,author:first.querySelector('em').textContent,
          code:first.querySelector('code').textContent,before:first.lastChild.textContent,
          after:last.firstChild.textContent,footer:last.querySelector('small').textContent,
          tag:last.querySelector('mark').textContent,files:last.querySelector('sup').textContent,
          links:[...article.querySelectorAll('.doc-toc a')].map(a=>a.getAttribute('href')),
          target:article.querySelector('p a').getAttribute('href'),
          br:article.querySelectorAll('header br,footer br').length,notes:article.querySelectorAll('header,footer').length,
          styled:!!doc.querySelector('style'),unsafe:doc.querySelectorAll('script,iframe,link,img,i,[onclick]').length};
      },html);
      assert.deepEqual(result,{title:styled?'YAML 标题':'手填标题',author:styled?'YAML 姓名':author,
        code:'<示例> & 年记.草稿.md',before:'<i>手填页首</i>',after:'手填页末',footer:'结尾年记.草稿1',
        tag:'结尾',files:'1',links:['#rm-section-1','#rm-section-2'],target:'#rm-section-1',br:4,notes:2,styled,unsafe:0});
    }
  }
  const error=await p.evaluate(()=>{
    const doc=document.implementation.createHTMLDocument(),article=doc.createElement('article');
    try{htmlExportOptions.metadata(doc,article,'文稿',{title:'字'.repeat(4096),template:{before:'<b>{{title}}</b>'.repeat(17)}})}
    catch(e){return e.message}
  });
  assert.match(error,/展开结果过长/);
  assert.equal(await p.evaluate(()=>state.text),data);
  await edit();assert.equal(await lead.inputValue(),before);
  await field('resetOptions').click();await field('cancel').click();
  assert.match(await download(false),/<mark>结尾/);
  await open();assert.equal(await download(false),pristine);
  await edit();assert.equal(await lead.inputValue(),'');await field('cancel').click();
  assert.deepEqual(requests,[]);
},{width:360,height:550});
console.log('Safe inline HTML templates preserve text, links, original manuscript and document boundaries');
