import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,at)=>p.evaluate(({text,at})=>{loadFile({name:'正文与引文.md',text});draw(at)},{text,at});
  const check=async(text,at,changed=true)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),active.start+el.selectionStart,el===document.activeElement,dirty]),[text,at,true,changed]);
  for(const [left,quote,expected] of [
    ['正文','> 第一行\n> 第二行\n>\n> 第二段','第一行\n第二行\n\n> 第二段'],
    ['### 标题','> 昼\n>\n> 夜','昼\n\n> 夜'],
    ['光🌛','> <https://example.org>','<https://example.org>'],
    ['文字','> 2 >\n>\n> **保留**\n>\n> 最后','2 >\n\n> **保留**\n>\n> 最后'],
  ]){
    const at=left.length,tail='\n\n结尾',text=left+'\n\n'+quote+tail;
    await open(text,at);await k.press('Delete');await check(left+expected+tail,at);
    await k.press('Meta+z');await check(text,at,false);
    await k.press('Meta+Shift+z');await check(left+expected+tail,at);
    await k.insertText('接');await check(left+'接'+expected+tail,at+1);
  }
  await open('\n\n> 引文',0);await k.press('Delete');await check('> 引文',2);
  const nested='段落\n\n> > 嵌套';await open(nested,2);await k.press('Delete');await check(nested,2,false);
  const long='正文\n\n> 晨\n>\n> 晚\n\n'+'保留正文。\n\n'.repeat(3600);
  await open(long,2);await k.press('Delete');await check(long.replace('\n\n> 晨\n>\n','晨\n\n'),2);
  await k.press('Meta+z');await check(long,2,false);
});
console.log('Mac forward joins take one quoted paragraph, including soft lines, without eating other quotes or literal > characters');
