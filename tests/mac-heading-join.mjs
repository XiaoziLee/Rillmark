import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,at)=>p.evaluate(({text,at})=>{loadFile({name:'合段.md',text});draw(at)},{text,at});
  const check=async(text,at,changed=true)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),active.start+el.selectionStart,el===document.activeElement,dirty]),[text,at,true,changed]);
  for(const [text,pos,key,expected,to] of [
    ['### 光\n\n与影',5,'Delete','### 光与影',5],
    ['### 光\n\n与影',7,'Backspace','### 光与影',5],
    ['光\n\n### 与影',1,'Delete','光与影',1],
    ['### 光\n\n## 🌃影',5,'Delete','### 光🌃影',5],
    ['### 光\n### 影',5,'Delete','### 光影',5],
    ['\n\n### 标题',0,'Delete','### 标题',4],
    ['段首\n\n\n\n### 标题',4,'Delete','段首\n\n### 标题',8],
    ['段首\n\n### 标题',8,'Backspace','段首\n\n标题',4],
    ['### 甲\n\n\n\n## 乙',7,'Backspace','### 甲\n\n## 乙',5],
    ['### 甲\n\n\n\n## 乙',5,'Delete','### 甲\n\n## 乙',5],
    ['\ufeff### 甲🌙\r\n\r\n## 乙\n\n尾\r',7,'beforeinput','\ufeff### 甲🌙乙\n\n尾\r',7],
    ['正文\n\n#标签',2,'Delete','正文#标签',2],
    ['光\n----\n\n与影',1,'Delete','光与影\n----',1],
    ['光\n====\n\n与影',8,'Backspace','光与影\n====',1],
    ['### 光 ###\n\n与影',5,'Delete','### 光与影 ###',5],
    ['### 光 ###\n\n与影',11,'Backspace','### 光与影 ###',5],
    ['光\n\n与影\n----',1,'Delete','光与影',1],
    ['光\n\n### 与影 ###',1,'Delete','光与影',1],
    ['光\n---\n\n### 与影 ###',1,'beforeinput','光与影\n---',1],
    ['### 光 ###\n\n与影\n====',5,'Delete','### 光与影 ###',5],
    ['光\n---\n\n与影\n====',1,'Delete','光与影\n---',1],
    ['光\n----\n\n与影\n下行',1,'Delete','光与影\n----\n下行',1],
    ['光\n----\n\n- 与影\n- 尾',1,'Delete','光与影\n----\n\n- 尾',1],
    ['### 光 ###\n\n> 与影\n>\n> 尾',5,'Delete','### 光与影 ###\n\n> 尾',5],
    ['\ufeff光🌙\r\n----\n\n与影\r\n\r\n尾\r',3,'Delete','\ufeff光🌙与影\r\n----\r\n\r\n尾\r',3],
    ['🌙\n----',2,'Backspace','',0],
    ['### 🌙 ###',4,'Delete','',0],
    ['e\u0301\n===',0,'beforeinput','',0],
  ]){
    await open(text,pos);
    if(key==='beforeinput')await f.evaluate(el=>el.dispatchEvent(new InputEvent('beforeinput',{
      inputType:'deleteContentForward',bubbles:true,cancelable:true})));
    else await k.press(key);
    await check(expected,to);
    await k.press('Meta+z');await check(text,pos,false);
    await k.press('Meta+Shift+z');await check(expected,to);
    await k.insertText('接');
    assert.equal(await f.evaluate(el=>active.start+el.selectionStart),to+1);
  }

  for(const [text,a,b] of [['光与影\n---',0,3],['### 光与影 ###',4,7]]){
    await open(text,b);
    await k.press('Delete');await check(text,b,false);
    await f.evaluate((el,[a,b])=>el.setSelectionRange(a,b,'backward'),[a,b]);
    await k.press('Backspace');await check('',0);
    await k.press('Meta+z');
    assert.deepEqual(await f.evaluate(el=>[serialized(),el.selectionStart,el.selectionEnd,el.selectionDirection]),
      [text,a,b,'backward']);
  }

  const gap='\n'.repeat(8000),source='甲'+gap+'乙';
  for(const [key,pos,to] of [['Delete',129,129],['Backspace',7873,7871]]){
    await open(source,pos);await k.press(key);
    await check('甲'+gap.slice(2)+'乙',to);
    await k.press('Meta+z');await check(source,pos,false);
  }
  const first='段落正文。\n\n'.repeat(31)+'### 光与影',rest='正文下一行。\n\n'.repeat(3600);
  const large=first+'\n\n## 晨光\n\n'+rest;
  await open(large,first.length);
  await p.evaluate(()=>{scrollPane.scrollTop=scrollPane.scrollHeight});
  await p.waitForFunction(()=>blocks[blocks.indexOf(active.block)+1]?.start>active.end+1000);
  await k.press('Delete');await check(first+'晨光\n\n'+rest,first.length);
  await k.press('Meta+z');await check(large,first.length,false);
});
console.log('Mac forward Delete keeps the left style, preserves titles after empty lines, and never drops skipped paragraphs');
