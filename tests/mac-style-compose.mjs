import {smartTab} from './helpers/smart-tab.mjs';
import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(smartTab);
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const begin=async text=>{
    await p.evaluate(text=>{loadFile({name:'样稿.md',text});draw(text.length);window.original=active.field},text);
    await k.press('Meta+b');
  };
  const read=()=>p.evaluate(()=>[state.text,dirty,active.field.selectionStart]);
  const preedit=data=>f.evaluate((el,data)=>{
    el.value=state.text+data;
    el.setSelectionRange(el.value.length,el.value.length);
    el.dispatchEvent(new InputEvent('input',{bubbles:true,data,inputType:'insertCompositionText',isComposing:true}));
    document.dispatchEvent(new Event('selectionchange'));
    return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))));
  },data);
  for(const text of ['','### 记录 ','> 🌙','- [ ] 天气 ']){
    await begin(text);
    await f.dispatchEvent('compositionstart');await preedit('chen');
    assert.equal(await q('.mac-marked-text').textContent(),'chen');
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty,document.activeElement===original]),[text,false,true]);
    await preedit('');await f.dispatchEvent('compositionend');
    assert.deepEqual(await read(),[text,false,text.length]);
    assert.equal(await q('.mac-style-hint').count(),2);
    await f.dispatchEvent('compositionstart');await preedit('晨光');await f.dispatchEvent('compositionend');
    assert.deepEqual(await read(),[text+'**晨光**',true,text.length+4]);
    await k.press('Tab');await k.press('Meta+z');assert.deepEqual(await read(),[text,false,text.length]);
    await k.press('Meta+Shift+z');assert.deepEqual(await read(),[text+'**晨光**',true,text.length+4]);
  }
  for(const [left,right] of [['(',')'],['「','」'],['“','”'],['[',']']]){
    await begin('题。');
    await k.insertText(left);
    assert.deepEqual(await read(),['题。**'+left+right+'**',true,5]);
    await k.insertText('晨');await k.insertText(right);
    assert.deepEqual(await read(),['题。**'+left+'晨'+right+'**',true,7]);
    await k.press('Tab');await k.insertText('。');
    assert.deepEqual(await read(),['题。**'+left+'晨'+right+'**。',true,10]);
  }
  if(p.context().browser().browserType().name()==='chromium'){
    await begin('。');
    const client=await p.context().newCDPSession(p);
    await client.send('Input.imeSetComposition',{text:'chen',selectionStart:4,selectionEnd:4});
    assert.deepEqual(await p.evaluate(()=>[composing,serialized(),dirty]),[true,'。',false]);
    await client.send('Input.insertText',{text:'晨光'});
    await p.waitForFunction(()=>!composing);
    assert.deepEqual(await read(),['。**晨光**',true,5]);
    await k.press('Meta+z');assert.deepEqual(await read(),['。',false,1]);
  }
});
console.log('Mac first formatted input keeps cancelled candidates, committed text and tracked pairs distinct');
