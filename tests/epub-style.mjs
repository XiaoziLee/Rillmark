import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.jobs=[];
    window.ipc={postMessage:raw=>{
      const job=JSON.parse(raw);
      if(job.op==='exportDocument')jobs.push(job);
    }};
  });
  const network=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(()=>rillNative({type:'opened',name:'书稿.md',documentId:55,
    text:'---\ncss: /personal/implicit.css\n---\n\n# 第一章\n\n正文'}));
  const box=q('#convert-settings'),row=box.locator('.epub-style'),input=row.locator('input');
  const format=box.locator('[name=format]'),submit=box.locator('[type=submit]');
  const sent=()=>p.evaluate(()=>jobs);
  const open=async()=>{
    await q('#export').click();await q('#export-document').click();
    assert.equal(await row.count(),1);
    assert.ok(await row.isHidden());await format.selectOption('epub');
    assert.ok(await row.isVisible());assert.ok(await submit.isEnabled());
  };
  const choose=data=>input.setInputFiles({name:'私人样式.css',mimeType:'text/css',buffer:Buffer.from(data)});
  const remove=row.getByText('移除样式',{exact:true});
  const css='/*私人信息*/#write h1, h2 { color: #458; } p { font-family:"Songti SC", serif; text-indent:2em; line-height:1.8 }';
  await open();
  const invalid=await p.evaluate(()=>{
    const bad=[
      'p{position:fixed}','p{background-image:url(https://invalid.test)}','@import "a.css";',
      '#write {--focus-opacity:.35}','p{ text-indent:5em }','body {max-width:800px}',
      'h3 {color:red!important}','p{font-family:private}', 'p{color:#000}'.repeat(121)
    ];
    const rejected=(fn,text)=>{try{fn(text);return false}catch{return true}};
    return [bad.every(value=>rejected(localThemeRules.parseBook,value)),
      rejected(localThemeRules.parse,'p { text-indent:2em }')];
  });
  assert.deepEqual(invalid,[true,true]);
  for(const data of [Buffer.from([255]),'x'.repeat(65537),'p {background:url("https://invalid.test/unsafe")}']){
    await choose(data);
    await row.getByText(/更换或移除样式/).waitFor();
    assert.ok(await submit.isDisabled());
    await box.locator('form').evaluate(form=>form.requestSubmit());
    assert.equal((await sent()).length,0);
  }
  const cover=box.locator('.convert-cover');
  await cover.locator('input').setInputFiles({name:'损坏.png',mimeType:'image/png',buffer:Buffer.from('invalid')});
  await cover.getByText(/移除封面后/).waitFor();
  await remove.click();
  assert.ok(await submit.isDisabled());
  await cover.getByText('移除封面',{exact:true}).click();
  assert.ok(await submit.isEnabled());
  await choose(css);
  await row.getByText(/2 条规则/).waitFor();
  assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await box.locator('.convert-presets summary').click();
  await box.locator('.preset-name input').fill('版式');
  await box.locator('[data-preset=add]').click();
  assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('rillmark.pandoc-presets.v1'))),
    [{name:'版式',format:'epub',settings:{}}]);
  await submit.click();
  assert.deepEqual((await sent()).at(-1).settings,{epubStyle:[
    {targets:['h1','h2'],entries:[['color','#445588']]},
    {targets:['p'],entries:[['font-family','"Songti SC",serif'],['text-indent','2em'],['line-height','1.8']]}
  ]});
  await open();await choose(css);await row.getByText(/2 条规则/).waitFor();
  await format.selectOption('docx');await format.selectOption('epub');
  await submit.click();
  assert.equal((await sent()).at(-1).settings,undefined);
  await open();
  await p.evaluate(()=>{
    const read=File.prototype.arrayBuffer;
    File.prototype.arrayBuffer=async function(){
      File.prototype.arrayBuffer=read;
      await new Promise(done=>window.finishRead=done);
      return read.call(this);
    };
  });
  await choose(css);await p.waitForFunction(()=>window.finishRead);
  assert.ok(await submit.isDisabled());
  await remove.click();await p.evaluate(()=>finishRead());
  await submit.click();
  assert.equal((await sent()).at(-1).settings,undefined);
  assert.deepEqual(network,[]);
},{width:355,height:610});
console.log('EPUB CSS accepts bounded typography only, never persists files, and isolates stale reads and cover errors');
