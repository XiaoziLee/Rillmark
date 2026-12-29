import assert from 'node:assert/strict';
import {test} from './browser.mjs';

const html=(name,theme)=>({name,format:'html',settings:{theme,outline:true,styledYaml:'append'}});
const image={name:'晚报',format:'image',settings:{format:'jpeg',quality:87,width:1080,font:16,scale:2,theme:'book'}};
const pdf={name:'信纸',format:'pdf',settings:{paper:'letter',width:210,height:297,wide:false,
  left:11,right:18,top:17,bottom:17,reading:'serif',palette:'reader',chapters:true,yaml:true}};
const word={name:'论文',format:'docx',settings:{reference:true,tocDepth:4}};
const put=(p,kind,items)=>p.evaluate(([kind,items])=>
  localStorage.setItem('rillmark.'+kind+'-presets.v1',JSON.stringify(items)),[kind,items]);
const menu=q=>q('#export-presets-menu');
const open=async q=>{
  await q('#export').click();
  await q('#export-presets').click();
  await menu(q).waitFor();
};
const entry=(q,kind)=>menu(q).locator('[data-kind="'+kind+'"] > button');

await test(async(p,k,f,q)=>{
  let downloads=0;
  p.on('download',()=>downloads++);
  await f.fill('仍在编辑的 **正文**');
  await open(q);
  assert.equal(await menu(q).locator('section').count(),3);
  await menu(q).locator('[data-kind=html] h4 button').click();
  const box=q('#html-settings');
  assert.equal(await box.locator('.convert-presets[open]').count(),1);
  await box.locator('[name=theme]').selectOption('night');
  await box.locator('.preset-name input').fill('短文');
  await k.press('Enter');
  await box.locator('[name=cancel]').click();
  await open(q);
  await entry(q,'html').click();
  assert.equal(await box.locator('[name=theme]').inputValue(),'night');
  await k.press('Escape');
  await put(p,'html',[html('夜读','night'),html('格式无效','future'),html('含脚本','reader'),
    html('晚报','book'),html('晚报','default'),{...html('勿显示','night'),path:'test'}]
    .map(item=>item.name==='含脚本'?{...item,settings:{...item.settings,script:'no'}}:item));
  await put(p,'pdf',[pdf]);
  await put(p,'pandoc',[word]);
  await put(p,'image',[image]);
  await open(q);
  assert.deepEqual(await entry(q,'html').allTextContents(),['夜读HTML','晚报HTML']);
  assert.equal(await entry(q,'pandoc').count(),0);
  const search=menu(q).locator('input');
  await search.fill('晚报');
  assert.equal(await menu(q).locator('section').count(),2);
  await search.fill('JpeG');await k.press('Enter');
  assert.equal(await q('#image-settings [name=format]').inputValue(),'jpeg');
  assert.equal(await q('#image-settings [name=width]').inputValue(),'1080');
  await k.press('Escape');
  await open(q);
  await search.fill('没有');await k.press('Enter');
  assert.match(await menu(q).locator('[role=status]').textContent(),/未找到/);
  await search.fill('夜读');
  await put(p,'html',[html('新排序','book'),html('夜读','reader')]);
  await entry(q,'html').click();
  assert.match(await menu(q).locator('[role=status]').textContent(),/重新选择/);
  assert.equal(await box.count(),0);
  await search.press('ArrowDown');await k.press('Enter');
  assert.equal(await box.locator('[name=theme]').inputValue(),'reader');
  assert.equal(await box.locator('[name=custom]').isChecked(),false);
  assert.equal(await box.locator('[name=styledYaml]').inputValue(),'append');
  assert.match(await box.locator('.convert-presets p').textContent(),/YAML/);
  await k.press('Escape');
  await open(q);
  await entry(q,'pdf').click();
  assert.equal(await q('#print-settings [name=paper]').inputValue(),'letter');
  assert.equal(await q('#print-settings [name=left]').inputValue(),'11');
  assert.equal(await q('#print-settings [name=yaml]').isChecked(),true);
  await k.press('Escape');
  assert.equal(await p.evaluate(()=>localStorage.getItem('rillmark.print-layout')),null);
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),['仍在编辑的 **正文**',true]);
  assert.equal(downloads,0);
},{width:360,height:640});

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.outgoing=[];
    window.ipc={postMessage:raw=>outgoing.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(()=>window.rillNative({type:'opened',name:'稿.md',documentId:2,text:'原来'}));
  await put(p,'pandoc',[{...word,name:'错层级',settings:{tocDepth:7}},word,
    {...word,name:'未知',format:'custom'},{...word,name:'路径',settings:{path:'no'}}]);
  await put(p,'image',[image]);
  await open(q);
  assert.equal(await entry(q,'pandoc').count(),1);
  await entry(q,'pandoc').click();
  const field=id=>q('#convert-settings [name="'+id+'"]');
  assert.equal(await field('format').inputValue(),'docx');
  assert.equal(await field('tocDepth').inputValue(),'4');
  assert.equal(await field('reference').isChecked(),true);
  const sent=()=>p.evaluate(()=>outgoing.filter(x=>x.op==='exportDocument'));
  assert.deepEqual(await sent(),[]);
  await q('#convert-settings [type=submit]').click();
  assert.deepEqual((await sent())[0].settings,{reference:true,tocDepth:4});
  await p.evaluate(()=>window.rillNative({type:'opened',name:'长稿.md',documentId:3,
    text:'开篇\n\n'+'x'.repeat(65528),large:true,page:0,offset:0,next:65536,size:2097153}));
  await open(q);
  assert.equal(await entry(q,'pandoc').count(),0);
  await entry(q,'image').click();
  assert.equal(await q('#image-settings [name=scope]').inputValue(),'whole');
  await k.press('Escape');
  await open(q);
  await p.evaluate(()=>window.rillNative({type:'opened',name:'新稿.md',documentId:4,text:'换稿'}));
  await menu(q).waitFor({state:'detached'});
  assert.equal((await sent()).length,1);
});
console.log('Export preset chooser validates the same rows as each format, rechecks reorders and always opens review first');
