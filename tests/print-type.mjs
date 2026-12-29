import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.evaluate(()=>loadFile({name:'字号.md',text:'# 页面\n\n正文与 **粗体**'}));
  const wide=q('#print-settings'),field=key=>wide.locator('[name='+key+']');
  const open=async()=>{await q('#export').click();await q('#print-options').click();await wide.waitFor()};
  const stored=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('rillmark.print-layout')));
  await open();
  assert.equal(await field('fontPoints').inputValue(),'');
  assert.equal(await field('lineHeight').inputValue(),'');
  await field('fontPoints').selectOption('10.5');
  await field('lineHeight').selectOption('2');
  await wide.locator('.convert-presets summary').click();
  await wide.locator('.preset-name input').fill('校对样张');
  await k.press('Enter');
  await field('resetOptions').click();
  assert.equal(await field('fontPoints').inputValue(),'');
  assert.equal(await field('lineHeight').inputValue(),'');
  await wide.locator('.preset-list button').click();
  assert.equal(await field('fontPoints').inputValue(),'10.5');
  assert.equal(await field('lineHeight').inputValue(),'2');
  assert.ok(await wide.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await wide.locator('[type=submit]').click();
  assert.equal((await stored()).fontPoints,10.5);
  assert.equal((await stored()).lineHeight,2);
  const validation=await p.evaluate(()=>{
    const values=JSON.parse(localStorage.getItem('rillmark.print-layout'));
    return [{fontPoints:'10.5'},{fontPoints:0},{fontPoints:20},{fontPoints:'12pt;display:none'},
      {lineHeight:'2'},{lineHeight:1.75},{lineHeight:Infinity}].map(delta=>
        !!printExportOptions.dimensions({...values,...delta}));
  });
  assert.deepEqual(validation,[false,false,true,false,false,true,false]);
  await p.emulateMedia({media:'print'});
  await p.evaluate(()=>dispatchEvent(new Event('beforeprint')));
  const sample=()=>q('#print-document').evaluate(el=>{
    const style=getComputedStyle(el);
    return [parseFloat(style.fontSize),parseFloat(style.lineHeight)];
  });
  assert.deepEqual(await sample(),[14,28]);
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  await p.emulateMedia({media:'screen'});
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(async()=>{
    // Ensure a real paged document without forcing a printer to typeset
    // millions of glyphs merely to inspect its type controls.
    const padding=('<!--'+'z'.repeat(50000)+'-->\n\n').repeat(42);
    await webOpen(new File(['# 长稿\n\n',padding,'最后一段'],'长稿.md'));
    window.print=()=>window.requestedPrint=true;
  });
  await open();
  assert.equal(await field('lineHeight').inputValue(),'2');
  assert.equal(await field('fontPoints').inputValue(),'10.5');
  await field('applyAndExport').click();
  await p.waitForFunction(()=>window.requestedPrint,null,{timeout:20000});
  await p.emulateMedia({media:'print'});
  assert.deepEqual(await sample(),[14,28]);
  assert.ok((await q('#print-document p').last().textContent()).includes('最后一段'));
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  await p.emulateMedia({media:'screen'});
  await open();await field('resetOptions').click();await wide.locator('[type=submit]').click();
  assert.equal((await stored()).fontPoints,undefined);
  assert.equal((await stored()).lineHeight,undefined);
},{width:360,height:640});
console.log('Print type settings and presets validate sizes and spacing and apply only to ordinary and streamed print projections');
