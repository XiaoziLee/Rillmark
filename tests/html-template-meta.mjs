import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

const author='"><script>1</script><link rel="stylesheet" href="https://invalid.example">{{today}}';
const data='---\ntitle: 发布版本\n---\n\n# 主标题\n\n某段内容';
await test(async(p,k,f,q)=>{
  const box=q('#html-settings'),field=id=>box.locator('[name="'+id+'"]');
  const meta=field('template-meta');
  const edit=async()=>{await q('#export').click();await q('#html-options').click()};
  await p.evaluate(text=>loadFile({name:'年记.md',text}),data);
  await edit();
  await field('heading').fill('独立标题');await field('author').fill(author);
  await box.locator('.html-yaml summary').click();
  await field('plainYaml').selectOption('replace');
  await box.locator('.html-template summary').click();
  for(const value of ['refresh = 0;url=https://invalid.example','viewport = unsafe','og:image = file:///myphoto',
    'og:url = https://invalid.example','dc.title = <b>1</b>','<link>','dc.creator=','dc.language = zh-CN\nDC.Language = en']){
    await meta.fill(value);await field('applyAndExport').click();
    assert.ok(await box.isVisible());
    assert.match(await box.locator('.html-template [role=alert]').textContent(),/元数据模板 · 第 [12] 行/);
    assert.ok(await meta.evaluate(el=>el===document.activeElement));
  }
  const source='OG:title = {{title}}\nog:site_name=出版 & 分享\n\nTwitter:description = {{description}}\n'+
    'dc.creator = {{author}}\ndc.publisher = "项目 = 示例"\ndc.subject = {{currentFileFullName}}';
  await meta.fill(source);
  await box.locator('[type=submit]').click();
  assert.doesNotMatch(await p.evaluate(()=>JSON.stringify(localStorage)),/dc\.|出版|invalid\.example/);
  for(const styled of [true,false]){
    const saved=p.waitForEvent('download');
    await q('#export').click();await q(styled?'#export-html':'#export-plain').click();
    const ordinary=await readFile(await (await saved).path(),'utf8');
    const stream=await p.evaluate(async({styled,text})=>{
      let output='';
      const writer=streamHtml('年记',styled?'':null,chunk=>output+=chunk,false,()=>{},false);
      const part={text,first:true};
      writer.inspect(part);writer.prepare();
      const pages=['\ufeff---\r\nti','tle: 发布版本\r\n---\r\n# 主标题'];
      await writer.header(await htmlExportOptions.stream({total:2,fetch:async i=>[{text:pages[i]}]},()=>{},styled));
      await writer.project(part);await writer.footer();
      return output;
    },{styled,text:data});
    for(const html of [ordinary,stream]){
      const result=await p.evaluate(html=>{
        const doc=new DOMParser().parseFromString(html,'text/html');
        const list=selector=>[...doc.querySelectorAll(selector)];
        return {title:doc.title,author:doc.querySelector('meta[name=author]').content,
          values:list('head meta[property],head meta[name^="dc."],head meta[name^="twitter:"]')
            .map(el=>[el.getAttribute('property'),el.name,el.content]),
          csp:list('meta[http-equiv]').map(el=>[el.httpEquiv,el.content.startsWith("default-src 'none'")]),
          unsafe:list('script,iframe,base,link,img,header,footer,body meta,[onclick]').length,
          body:doc.querySelector('article p').textContent};
      },html);
      const title=styled?'独立标题':'发布版本';
      assert.deepEqual(result,{title,author,values:[['og:title','',title],['og:site_name','','出版 & 分享'],
        [null,'dc.creator',author],[null,'dc.publisher','"项目 = 示例"'],[null,'dc.subject','年记.md']],
        csp:[['Content-Security-Policy',true]],unsafe:0,body:'某段内容'});
    }
  }
  await edit();
  assert.equal(await meta.inputValue(),source);
  await field('resetOptions').click();await box.locator('[type=submit]').click();
  assert.equal(await p.evaluate(()=>htmlExportOptions.capture(true).fields.template),undefined);
});
console.log('Selected metadata stays in HTML head only and cannot alter policy or request resources');
