import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const check=async(text,start,end=start)=>assert.deepEqual(
    await f.evaluate(t=>[state.text,active.start+t.selectionStart,active.start+t.selectionEnd]),[text,start,end]);
  for(const [probe,formatted,key='Meta+b'] of [
    ['观察 sunr|ise 之后','观察 **sunr|ise** 之后'],
    ['观察 sunrise|','观察 **sunrise|**'],
    ['今天看到晨光|','**今天看到晨光|**'],
    ['天气 晴|朗 今天','天气 **晴|朗** 今天'],
    ['今天看|到晨光','**今天看|到晨光**'],
    ['变量 abc_23-|def','变量 abc_23-**|def**'],
    ['早晨|ABC123','早晨**|ABC123**'],
    ['变量 abc_23|-def','变量 **abc_23|**-def'],
    ['看看 sunr|ise 之后','看看 *sunr|ise* 之后','Meta+i'],
    ['下雨了，明天|再看','下雨了，<u>明天|再看</u>','Meta+u'],
    ['### 🌅 e\u0301cl|air','### 🌅 **e\u0301cl|air**'],
    ['- 首项\n- [ ] 核对|记录','- 首项\n- [ ] **核对|记录**'],
    ['> 检查数|值','> **检查数|值**'],
    ['写 *some wo|rd*','写 *some **wo|rd***']
  ]){
    const text=probe.replace('|',''),at=probe.indexOf('|');
    const wrapped=formatted.replace('|',''),pos=formatted.indexOf('|');
    await p.evaluate(({text,at})=>{loadFile({name:'观察.md',text});draw(at)}, {text,at});
    await k.press(key);await check(wrapped,pos);
    await k.insertText('甲');await check(formatted.replace('|','甲'),pos+1);
    await k.press('Meta+z');await check(wrapped,pos);
    await k.press('Meta+z');await check(text,at);
    await k.press('Meta+Shift+z');await check(wrapped,pos);
    await k.press(key);await check(text,at);
  }
  await p.evaluate(()=>{loadFile({name:'词首.md',text:'sunrise light'});draw(0)});
  await k.press('Meta+b');await check('**sunrise** light',2,9);
  await k.insertText('甲');await check('**甲** light',3);
  await k.press('Meta+z');await check('**sunrise** light',2,9);
  await k.press('Meta+z');await check('sunrise light',0);
  await p.evaluate(()=>{loadFile({name:'图注.md',text:'观察 sunrise'});draw(6,10)});
  await k.press('Meta+b');await check('观察 sun**rise**',8,12);
  await k.insertText('甲');await check('观察 sun**甲**',9);
});
console.log('Mac word formatting uses local writing runs and preserves internal caret, selection and undo');
