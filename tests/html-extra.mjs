import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

const data='---\ntitle: 正文标题\nauthor: 署名 {{today}}\ndescription: 新摘要\nprivate: 私有字段\n---\n\n'+
  '[toc]\n\n# 序幕\n\n[出发](#往事-1)\n\n## 往事\n\n## 往事';
const attack='</header><script>私有脚本</script><img src=x>';
const metadata='"><link rel="stylesheet" href="https://invalid.example">';
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(12000);
  const box=q('#html-settings'),field=key=>box.locator('[name="'+key+'"]');
  const edit=async()=>{
    await q('#export').click();await q('#html-options').click();await box.waitFor();
  };
  const apply=()=>box.locator('[type=submit]').click();
  const open=()=>p.evaluate(text=>loadFile({name:'年记.草稿.md',text}),data);
  const download=async id=>{
    const saved=p.waitForEvent('download');
    await q('#export').click();await q(id).click();
    return readFile(await (await saved).path(),'utf8');
  };
  await open();await edit();
  await field('outline').check();
  await field('heading').fill('手填标题');
  await field('author').fill('手填写名');
  await field('description').fill('手填摘要');
  await box.locator('.html-extras summary').click();
  assert.ok(await box.evaluate(node=>node.scrollWidth<=node.clientWidth));
  await field('keywords').fill('天文, {{title}}, {{description}}');
  await field('copyright').fill('© {{author}} '+metadata);
  await field('header').fill('{{title}} / {{currentFileFullName}} · '+attack);
  await field('footer').fill('{{author}} | {{currentFileName}} {{toString}} {{secret}} {{today}}');
  await box.locator('.html-yaml summary').click();
  await field('styledYaml').selectOption('replace');
  await box.locator('.convert-presets summary').click();
  await box.locator('.preset-name input').fill('公开排版');
  await box.locator('[data-preset=add]').click();
  await apply();
  assert.doesNotMatch(await p.evaluate(()=>JSON.stringify(localStorage)),/手填|私有脚本|天文|invalid\.example|手填摘要/);
  const inspect=async(html,styled,side)=>{
    const result=await p.evaluate(html=>{
      const doc=new DOMParser().parseFromString(html,'text/html');
      const select=selector=>doc.querySelector(selector),article=select('article');
      return {keywords:select('meta[name=keywords]')?.content,copyright:select('meta[name=copyright]')?.content,
        first:article.firstElementChild.textContent,last:article.lastElementChild.textContent,
        count:doc.querySelectorAll('meta[name=keywords],meta[name=copyright],.rm-leadnote,.rm-endnote').length,
        theme:!!select('style'),sidebar:!!select('#rm-outline'),
        links:[...doc.querySelectorAll('article .doc-toc a')].map(a=>a.getAttribute('href')),
        target:select('article p a')?.getAttribute('href'),unsafe:doc.querySelectorAll('script,link,img,iframe,[onclick]').length};
    },html);
    const title=styled?'正文标题':'手填标题',author=styled?'署名 {{today}}':'手填写名';
    assert.match(result.last,/\d{4}-\d{2}-\d{2}$/);
    assert.deepEqual({...result,last:result.last.slice(0,-10)},{
      keywords:'天文, '+title+', '+(styled?'新摘要':'手填摘要'),copyright:'© '+author+' '+metadata,
      first:title+' / 年记.草稿.md · '+attack,last:author+' | 年记.草稿 {{toString}} {{secret}} ',
      count:4,theme:styled,sidebar:side,links:['#rm-section-1','#rm-section-2','#rm-section-3'],
      target:'#rm-section-3',unsafe:0
    });
    assert.ok(!html.includes('私有字段'));
  };
  for(const styled of [true,false]){
    await inspect(await download(styled?'#export-html':'#export-plain'),styled,styled);
    const stream=await p.evaluate(async({styled,text})=>{
      let output='';
      const writer=streamHtml('年记.草稿',styled?'':null,chunk=>output+=chunk,false,()=>{},true);
      const part={text,first:true};
      writer.inspect(part);writer.prepare();
      await writer.header(await htmlExportOptions.stream({total:1,fetch:async()=>[{text}]},()=>{},styled));
      await writer.project(part);await writer.footer();
      return output;
    },{styled,text:data});
    await inspect(stream,styled,styled);
  }
  await edit();
  assert.equal(await field('header').isVisible(),true);
  await field('resetOptions').click();await field('cancel').click();
  assert.match(await download('#export-plain'),/rm-leadnote/);
  await edit();await field('resetOptions').click();await apply();
  assert.doesNotMatch(await download('#export-plain'),/rm-leadnote|rm-endnote|name="keywords"|name="copyright"/);
  await open();await edit();
  for(const key of ['keywords','copyright','header','footer'])assert.equal(await field(key).inputValue(),'');
  await field('cancel').click();
  const checks=await p.evaluate(()=>{
    const doc=document.implementation.createHTMLDocument(),article=doc.createElement('article');
    const result=[];
    const name=state.name;
    state.name='C:\\个人资料\\书稿.md';
    try{
      htmlExportOptions.metadata(doc,article,'/资料/书稿',{header:'{{currentFileName}} · {{currentFileFullName}}'});
      result.push(doc.title,article.firstElementChild.textContent);
    }finally{state.name=name}
    const h=doc.createElement('h1');h.textContent='字'.repeat(4096);article.append(h);
    htmlExportOptions.metadata(doc,article,'标题',{header:'{{title}}'.repeat(16)});
    result.push(article.firstElementChild.textContent.length);
    for(const key of ['header','footer','copyright','keywords']){
      try{htmlExportOptions.metadata(doc,article,'标题',{[key]:'{{title}}'.repeat(17)})}
      catch(error){result.push(error.message)}
    }
    return result;
  });
  assert.deepEqual(checks.slice(0,3),['书稿','书稿 · 书稿.md',65536]);
  assert.equal(checks.length,7);
  for(const message of checks.slice(3))assert.match(message,/附加内容过长/);
},{width:360,height:550});
console.log('HTML head metadata and body notes stay text-only, isolated and single-pass in both streaming modes');
