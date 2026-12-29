import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const box=q('#html-settings'),field=id=>box.locator('[name="'+id+'"]');
  const enter=async()=>{await q('#export').click();await q('#html-options').click()};
  const apply=()=>box.locator('[type=submit]').click();
  await enter();
  await field('footer').fill('所有格式都要显示的说明');
  await box.locator('.html-template summary').click();
  const scope=field('templateScope');
  assert.equal(await scope.inputValue(),'both');
  await field('template-before').fill('<b>页首</b>');
  await field('template-meta').fill('dc.language=zh-CN');
  for(const mode of ['plain','styled','both']){
    await scope.selectOption(mode);
    if(mode==='plain'){
      await box.locator('.convert-presets summary').click();
      await field('saveTemplate').check();
      await box.locator('.preset-name input').fill('无样式');
      await box.locator('[data-preset=add]').click();
    }
    await apply();
    const result=await p.evaluate(async()=>{
      const output=[];
      for(const styled of [true,false]){
        const regular=htmlExportOptions.capture(styled);
        const stream=await htmlExportOptions.stream({total:0},()=>{},styled);
        for(const {fields} of [regular,stream]){
          const doc=document.implementation.createHTMLDocument(),article=doc.createElement('article');
          const notes=htmlExportOptions.metadata(doc,article,'示例',fields);
          output.push([!!notes.header,!!doc.querySelector('meta[name="dc.language"]'),article.lastElementChild.textContent]);
        }
      }
      return output;
    });
    assert.deepEqual(result,[true,true,false,false].map(styled=>{
      const active=mode==='both'||mode===(styled?'styled':'plain');
      return [active,active,'所有格式都要显示的说明'];
    }));
    await enter();assert.equal(await scope.inputValue(),mode);
  }
  await box.locator('.convert-presets summary').click();
  await box.locator('.preset-list button').click();
  assert.equal(await scope.inputValue(),'plain');
  await field('resetOptions').click();assert.equal(await scope.inputValue(),'both');
  await field('cancel').click();
  assert.deepEqual(await p.evaluate(()=>[
    htmlTemplate.valid({before:'x',scope:'all'}),htmlTemplate.valid({before:'x',scope:'styled'}),
    htmlTemplate.valid({scope:'plain'}),htmlTemplate.valid({meta:'dc.language=zh',scope:5})
  ]),[false,true,false,false]);
});
console.log('HTML template scope is explicit for styled and plain exports, independently of manual notes');
