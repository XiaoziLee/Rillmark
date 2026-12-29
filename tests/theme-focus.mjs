import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const base='.on-focus-mode #write > *:not(.md-focus) {opacity:0.46;}';
  const invalid=await p.evaluate(rule=>{
    const altered=['p {opacity:.4}','p{--focus-opacity:.4}',rule.replace('.46',''),
      rule.replace('0.46','0.12'),rule.replace('0.46','1.001'),rule.replace('.md-focus','img'),
      rule.replace('opacity','color'),rule.replace('0.46','var(--other)'),
      rule.replace('0.46','0.46;position:absolute'),rule.replace('0.46','0.46!important')];
    return altered.filter(text=>{try{localThemeRules.parse(text);return true}catch{return false}});
  },base);
  assert.deepEqual(invalid,[]);
  const text='# 题\n\n活动段落\n\n末段';
  await p.evaluate(text=>loadFile({name:'focus.md',text}),text);
  const opacity=()=>q('#paper .block').evaluateAll(rows=>rows.map(r=>+getComputedStyle(r).opacity));
  await q('#paper p').first().click();
  await f.evaluate(n=>{window.original=n;n.setSelectionRange(1,3,'backward')});
  await k.press('F8');assert.deepEqual(await opacity(),[.35,1,.35]);
  await q('#view').click();await q('#local-themes').click();
  await q('#local-input').setInputFiles([
    {name:'专注.css',buffer:Buffer.from('p {color:#444}'+base),mimeType:'text/css'},
    {name:'专注.user.css',buffer:Buffer.from('#write {--focus-opacity:.67}'),mimeType:'text/css'}]);
  await q('#local-list label').nth(1).waitFor();
  assert.deepEqual(await opacity(),[.67,1,.67]);
  assert.doesNotMatch(await p.evaluate(()=>captureLocalThemeCSS()),/opacity|focus/);
  await q('#local-list label').nth(1).locator('input').uncheck();
  assert.deepEqual(await opacity(),[.46,1,.46]);
  await k.press('Escape');
  assert.deepEqual(await f.evaluate(n=>[n===original,n.selectionStart,n.selectionEnd,n.selectionDirection]),[true,1,3,'backward']);
  await k.press('F8');assert.deepEqual(await opacity(),[1,1,1]);
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(text=>loadFile({name:'focus.md',text}),text);
  await q('#paper p').last().click();await k.press('F8');
  assert.deepEqual(await opacity(),[.46,.46,1]);
  await p.emulateMedia({media:'print'});assert.deepEqual(await opacity(),[1,1,1]);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
});
