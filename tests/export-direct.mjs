import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const open=async(q,id)=>{await q('#export').click();await q('#'+id+'-options').click()};
const name=(q,id,key)=>q('#'+id+'-settings [name='+key+']');
await test(async(p,k,f,q)=>{
  await f.fill('**待导出的文字**');
  const html=key=>name(q,'html',key);
  const print=key=>name(q,'print',key);
  let count=0;
  p.on('download',()=>count++);
  await open(q,'html');
  await html('author').fill('未提交');
  await html('cancel').click();
  assert.equal(count,0);
  await open(q,'html');
  assert.equal(await html('author').inputValue(),'');
  await html('theme').selectOption('night');
  await html('author').fill('纸飞机');
  await q('#html-settings [type=submit]').click();
  assert.equal(count,0);
  for(const format of ['export-plain','export-html']){
    await open(q,'html');
    await html('directFormat').selectOption(format);
    assert.equal(await q('#html-settings').evaluate(node=>node.scrollWidth<=node.clientWidth),true);
    const pending=p.waitForEvent('download');
    await html('applyAndExport').click();
    const file=await pending;
    const text=await readFile(await file.path(),'utf8');
    assert.match(text,/纸飞机/);
    assert.match(text,/<strong>待导出的文字<\/strong>/);
    assert.equal(/<style[ >]/.test(text),format==='export-html');
  }
  assert.equal(count,2);
  await p.evaluate(()=>window.print=()=>{window.printed=document.querySelector('#print-layout').textContent});
  await open(q,'print');
  await print('paper').selectOption('a5');
  await print('left').fill('125');
  assert.equal(await print('applyAndExport').isDisabled(),true);
  await print('left').fill('14');
  assert.equal(await print('applyAndExport').isDisabled(),false);
  await print('applyAndExport').click();
  await p.waitForFunction(()=>window.printed);
  assert.match(await p.evaluate(()=>window.printed),/148mm 210mm/);
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),['**待导出的文字**',true]);
},{width:360,height:640});

await test(async(p,k,f,q)=>{
  await p.evaluate(async()=>{
    await webOpen(new File(['# 第一页\n\n~~~text\n','甲'.repeat(710000),'\n~~~\n\n# 最后一页'],'全稿.md'));
    localStorage.setItem('rillmark.html-presets.v1',JSON.stringify([
      {name:'读者',format:'html',settings:{theme:'book',outline:false}}
    ]));
  });
  await q('#export').click();
  await q('#export-presets').click();
  await q('#export-presets-menu [data-kind=html] > button').click();
  const format=name(q,'html','directFormat');
  assert.equal(await format.inputValue(),'export-stream-html');
  await format.selectOption('export-plain');
  await name(q,'html','heading').fill('本次导出');
  const download=p.waitForEvent('download',{timeout:20000});
  await name(q,'html','applyAndExport').click();
  const html=await readFile(await (await download).path(),'utf8');
  assert.ok(html.includes('<title>本次导出</title>')&&html.includes('最后一页')&&!html.includes('<style'));
  assert.deepEqual(await p.evaluate(()=>[state.large,pageBusy,dirty]),[true,false,false]);
});
console.log('Save settings only or apply and export HTML/print in one step, preserving validation and unsaved changes');
