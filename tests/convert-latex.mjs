import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const text='# 书稿\n\n正文 $x^2$';
  await p.addInitScript(()=>{
    window.outgoing=[];
    window.ipc={postMessage:raw=>outgoing.push(JSON.parse(raw))};
  });
  await p.reload();
  await q('body[data-ready]').waitFor();
  await p.evaluate(text=>window.rillNative({type:'opened',name:'稿.md',documentId:7,text}),text);
  const open=async()=>{await q('#export').click();await q('#export-document').click();};
  const box=q('#convert-settings'),tex=box.locator('.convert-latex');
  const field=id=>box.locator('[name="'+id+'"]');
  const format=id=>field('format').selectOption(id);
  const sent=()=>p.evaluate(()=>outgoing.filter(x=>x.op==='exportDocument'));
  const submit=()=>box.locator('button[type=submit]').click();
  await open();
  assert.ok(await tex.isHidden()&&await field('texPaper').isDisabled());
  await format('latex');
  assert.match(await tex.innerText(),/一级标题作为节/);
  for(const [cls,division] of [['ctexart','节'],['ctexrep','章'],['ctexbook','章']]){
    await field('texClass').selectOption(cls);
    const hint=await tex.locator('p').innerText();
    assert.ok(hint.includes('一级标题作为'+division));
    assert.match(hint,/XeLaTeX.*ctex.*Fandol/);
    assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth));
  }
  assert.match(await tex.innerText(),/一级标题作为章/);
  await field('texPaper').selectOption('a5');
  await field('texSize').selectOption('12');
  await field('texNumber').check();
  await field('toc').check();
  await field('tocDepth').fill('2');
  assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await box.locator('.convert-presets summary').click();
  await box.locator('.preset-name input').fill('中文小册');
  await box.locator('[data-preset=add]').click();
  const latex={class:'ctexbook',paper:'a5',fontSize:12,numberSections:true};
  const settings={tocDepth:2,latex};
  assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('rillmark.pandoc-presets.v1'))),
      [{name:'中文小册',format:'latex',settings}]);
  await format('plain');
  assert.ok(await tex.isHidden()&&await field('texNumber').isDisabled());
  await submit();
  assert.deepEqual(await sent(),[{op:'exportDocument',format:'plain',text,documentId:7}]);
  await p.evaluate(()=>rillNative({type:'conversion',message:'完成'}));
  await open();
  await format('latex');
  const presets=box.locator('.convert-presets');
  if(!await presets.evaluate(el=>el.open))await presets.locator('summary').click();
  await presets.locator('.preset-list button').click();
  await presets.locator('[data-preset=reset]').click();
  assert.equal(await field('texClass').inputValue(),'article');
  assert.doesNotMatch(await tex.locator('p').innerText(),/Fandol/);
  assert.equal(await field('texPaper').inputValue(),'default');
  assert.equal(await field('texSize').inputValue(),'10');
  assert.equal(await field('texNumber').isChecked(),false);
  await format('docx');
  await presets.locator('.preset-list button').click();
  assert.equal(await field('format').inputValue(),'latex');
  assert.equal(await field('texClass').inputValue(),'ctexbook');
  assert.equal(await field('texPaper').inputValue(),'a5');
  assert.equal(await field('texSize').inputValue(),'12');
  assert.ok(await field('texNumber').isChecked());
  await submit();
  assert.deepEqual((await sent()).at(-1),{op:'exportDocument',format:'latex',settings,text,documentId:7});
  assert.ok(await p.evaluate(latex=>{
    const {valid}=pandocRules([['group',[['latex','TeX'],['docx','Word']]]]);
    return valid('latex',{latex})&&!valid('docx',{latex})&&
      [{class:'custom'},{paper:'a3'},{fontSize:'11'},{fontSize:13},{numberSections:1},{engine:'custom'}]
        .every(bad=>!valid('latex',{latex:{...latex,...bad}}));
  },latex));
},{width:340,height:510});
console.log('LaTeX layout presets, defaults, strict format isolation and narrow dialog OK');
