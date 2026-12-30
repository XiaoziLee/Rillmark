import assert from 'node:assert/strict';
import {test,browserType} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const raw='\ufeff| t | v |\r\n| --- | --- |\r\n| 4 | 负值 |';
  const cell=q('.grid-editor input:focus');
  const state=()=>p.evaluate(()=>[serialized(),dirty]);
  const enter=async()=>{
    await p.evaluate(text=>loadFile({name:'Cart.md',text}),raw+'\r\n');
    await k.press('Meta+ArrowDown');await cell.waitFor();
    await k.press('ArrowDown');await f.waitFor();
    await f.evaluate(el=>window.originalInput=el);
  };
  const untouched=async()=>{
    assert.deepEqual(await state(),[raw+'\r\n',false]);
    assert.ok(await p.evaluate(()=>document.activeElement===originalInput&&originalInput===active.field));
  };
  const verify=async content=>{
    const text=raw+'\r\n\r\n'+content+'\r\n';
    assert.deepEqual(await state(),[text,true]);
    await k.press('Meta+z');await cell.waitFor();
    assert.equal(await cell.inputValue(),'负值');
    assert.deepEqual(await state(),[raw+'\r\n',false]);
    await k.press('Meta+Shift+z');assert.deepEqual(await state(),[text,true]);
    await k.insertText('。');
    assert.equal(await p.evaluate(()=>serialized()),text.slice(0,-2)+'。\r\n');
  };
  const marked=value=>f.evaluate((el,value)=>{
    el.value=value;el.setSelectionRange(value.length,value.length);
    el.dispatchEvent(new InputEvent('input',{data:value,bubbles:true,
      inputType:'insertCompositionText',isComposing:true}));
  },value);
  await enter();await f.dispatchEvent('compositionstart');
  await marked('zhuan');await untouched();
  await marked('');await f.dispatchEvent('compositionend');await untouched();
  await f.dispatchEvent('compositionstart');await marked('zhuan');await marked('转向');
  await untouched();await f.dispatchEvent('compositionend');await verify('转向');
  if(browserType.name()==='chromium'){
    await enter();
    const session=await p.context().newCDPSession(p);
    await session.send('Input.imeSetComposition',{text:'zhuan',selectionStart:5,selectionEnd:5});
    await untouched();
    await session.send('Input.insertText',{text:'转向'});
    await p.waitForFunction(()=>!composing);await verify('转向');
  }
  for(const [prefix,selector] of [['### ','.mac-heading-draft'],['> ','.mac-structured blockquote']]){
    await enter();await k.type(prefix);await q(selector).waitFor();
    await k.insertText('方向');await k.press('Escape');
    assert.deepEqual(await state(),[raw+'\r\n\r\n'+prefix+'方向\r\n',true]);
    assert.equal(await q('#paper tr').count(),2);
    assert.equal(await q('#paper '+(prefix==='> '?'blockquote':'h3')).evaluate(el=>el.textContent.trim()),'方向');
  }
});
console.log('Mac table exits keep a cancelled composition clean, commit once, and accept a typed heading or quote');
