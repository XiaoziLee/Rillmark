import assert from 'node:assert/strict';
import {test,browserType} from './browser.mjs';
import {settings,printPDF} from './print-pdf.js';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(20000);
  await p.evaluate(()=>{window.prints=0;window.print=()=>prints++});
  const body='# Start\n\nBODYMARK[^n1] and again[^n1] and two[^n2].\n\n';
  const notes='[^n1]: FIRSTNOTE\n\n[^n2]: SECONDNOTE\n';
  const apply=async on=>{
    const field=await settings(q);
    await field('paper').selectOption('a4');
    await field('chapters').setChecked(on);
    await q('#print-settings [type=submit]').click();
  };
  let prints=0;
  const verify=async(name,count)=>{
    await q('#export').click();
    await q('#print').click();
    await p.waitForFunction(n=>window.prints===n,++prints);
    await p.emulateMedia({media:'print'});
    const doc=q('#print-document');
    const actual=await doc.locator(':scope > aside.footnote').evaluateAll(items=>
      items.map(item=>[item.classList.contains('rm-print-break'),item.querySelectorAll('a.footnote-back').length]));
    assert.deepEqual(actual,[[count===2,2],[false,1]],name);
    assert.equal(await doc.locator('a.footnote-ref').count(),3);
    if(browserType.name()==='chromium'){
      const {body}=await printPDF(p,'endnotes-'+name,count);
      if(body){
        assert.match(body[0],/BODYMARK/);
        if(count===2)assert.doesNotMatch(body[0],/FIRSTNOTE|SECONDNOTE/);
        assert.match(body.at(-1),/FIRSTNOTE[\s\S]*SECONDNOTE/);
      }
    }
    await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
    await p.emulateMedia({media:'screen'});
    assert.deepEqual(await p.evaluate(()=>[pageBusy,dirty]),[false,false]);
  };
  await p.evaluate(text=>loadFile({text,name:'注释.md'}),body+notes);
  await apply(false);
  await verify('off',1);
  await apply(true);
  await verify('on',2);
  await p.evaluate(text=>loadFile({text,name:'手动.md'}),body+'<!-- pagebreak -->\n\n'+notes);
  await verify('manual',2);
  await p.evaluate(text=>loadFile({text,name:'中段.md'}),body+notes+'\n正文接续\n');
  await verify('inline',1);
  await p.evaluate(async ([body,notes])=>{
    const long=('<!-- '+'x'.repeat(32760)+' -->\n\n').repeat(65);
    await webOpen(new File([body,long,notes],'远距脚注.md'));
  },[body,notes]);
  await q('#paper.continuous').waitFor();
  await verify('stream',2);
  const guards=await p.evaluate(()=>{
    const probe=(content,printing)=>{
      const article=document.createElement('article');
      article.innerHTML=content+'<aside class="footnote">脚注</aside>';
      printExportOptions.breaks(article,printing);
      return !!article.querySelector('.rm-print-break');
    };
    return [probe('',true),probe('<h1>标题</h1>',false)];
  });
  assert.deepEqual(guards,[false,false]);
});
console.log('Endnotes start on a single new print page after the body in ordinary and streamed documents');
