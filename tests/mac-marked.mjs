import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const [src,where] of [['### 光影','h3'],['> 光影','blockquote'],['- 光影','li'],['**光影**','strong']]){
    const at=src.indexOf('影');
    await p.evaluate(({text,at})=>{loadFile({text,name:'输入.md'});draw(at);window.initialField=active.field}, {text:src,at});
    const node=q('.inline-sheet '+where);
    await node.waitFor();
    const top=(await node.boundingBox()).y;
    const emit=async data=>f.evaluate((el,{data,src,at})=>{
      el.value=src.slice(0,at)+data+src.slice(at);
      el.setSelectionRange(at+data.length,at+data.length);
      el.dispatchEvent(new InputEvent('input',{bubbles:true,data,inputType:'insertCompositionText',isComposing:true}));
      document.dispatchEvent(new Event('selectionchange'));
    },{data,src,at});
    await f.dispatchEvent('compositionstart');
    await emit('y');await emit('yu');
    await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    assert.equal(await q('.mac-marked-text').textContent(),'yu');
    assert.ok(Math.abs((await node.boundingBox()).y-top)<1);
    assert.deepEqual(await p.evaluate(()=>[state.text,dirty,active.field===initialField,document.activeElement===initialField]),[src,false,true,true]);
    await emit('');await f.dispatchEvent('compositionend');
    assert.equal(await q('.mac-marked-text').count(),0);
    assert.equal(await p.evaluate(()=>state.text),src);
    await f.dispatchEvent('compositionstart');await emit('与');await f.dispatchEvent('compositionend');
    assert.equal(await p.evaluate(()=>state.text),src.replace('光影','光与影'));
    await k.press('Meta+z');assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),[src,false]);
  }
});
console.log('Mac IME preedit keeps headings, quotes, list markers and emphasis stationary until a single commit');
