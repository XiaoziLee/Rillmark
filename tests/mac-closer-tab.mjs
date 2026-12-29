import {smartTab} from './helpers/smart-tab.mjs';
import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const ready=async()=>{await p.reload();await q('body[data-ready]').waitFor()};
  await p.addInitScript(smartTab);
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await ready();
  const open=(text,at)=>p.evaluate(({text,at})=>{
    loadFile({name:'引号.md',text});draw(at);
  },{text,at});
  const check=async(text,at,dirty=false)=>assert.deepEqual(
    await f.evaluate(el=>[state.text,active.start+el.selectionStart,active.start+el.selectionEnd,dirty]),[text,at,at,dirty]);
  for(const pair of ['()','[]','{}','""',"''",'（）','【】','「」','『』','《》','“”','‘’','〈〉','«»']){
    const text='🌧'+pair[0]+'甲'+pair[1]+'。';
    await open(text,4);await k.press('Tab');await check(text,5);
    await k.insertText('乙');await check(text.slice(0,5)+'乙。',6,true);
    await k.press('Meta+z');await check(text,5);
  }
  for(const [text,at] of [['晴 (好 )',4],["don't",3],['\'ab\\" cd\'',4],['a）',0]]){
    await open(text,at);await k.press('Tab');
    await check(text.slice(0,at)+'    '+text.slice(at),at+4,true);
  }
  await open('',0);await k.type('(');await k.insertText('「');await k.insertText('晨光');
  await check('(「晨光」)',4,true);await k.press('Tab');await check('(「晨光」)',5,true);
  await k.press('Tab');await k.insertText('。');await check('(「晨光」)。',7,true);
  await k.press('Meta+z');await check('(「晨光」)',6,true);
  const list='- 昨日\n- **「甲」**';
  await open(list,list.indexOf('」'));await k.press('Tab');await check(list,list.length);
  await open('「笔记」',3);await k.press('Meta+/');await k.press('Tab');await check('「笔记」',4);
  await k.press('Meta+/');
  await open('|甲|乙|\n|---|---|\n|（左）|右|',0);
  const cell=q('#paper input:focus');
  await q('td').first().click();await cell.evaluate(el=>el.setSelectionRange(2,2));
  await k.press('Tab');assert.equal(await cell.evaluate(el=>el.selectionStart),3);
  await k.press('Tab');assert.equal(await cell.inputValue(),'右');
  await k.press('Escape');
  await k.press('Meta+,');await q('#preferences input').first().fill('右括号');
  await q('#tab-closers').click();await q('#pref-done').click();
  await ready();await open('「甲」',2);await k.press('Tab');await check('「甲    」',6,true);
  await open('**「甲」**',4);await k.press('Tab');await check('**「甲」**',7);
});
console.log('Mac Tab skips a single adjacent closing bracket or quote after handling inline formats');
