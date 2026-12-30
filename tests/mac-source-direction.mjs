import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macAway} from './helpers/mac-away.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const read=()=>p.evaluate(()=>{
    const t=active.field;
    return [t.value.slice(t.selectionStart,t.selectionEnd),t.selectionDirection,state.raw];
  });
  const select=async(back,word)=>{
    const key=back?'Shift+ArrowLeft':'Shift+ArrowRight';
    for(const c of word)await k.press(key);
    const dir=back?'backward':'forward';
    assert.deepEqual(await read(),[word,dir,false]);
    for(const raw of [true,false]){
      await k.press('Meta+/');
      assert.deepEqual(await read(),[word,dir,raw]);
    }
    await k.press(back?'Shift+ArrowRight':'Shift+ArrowLeft');
    const short=back?word.slice(1):word.slice(0,-1);
    assert.deepEqual(await read(),[short,dir,false]);
    await k.press('Backspace');
    return short;
  };
  for(const line of ['From sunrise to dusk','### From **sunrise** to dusk','> From sunrise to dusk','- [ ] From sunrise to dusk']){
    const text='\ufeffDawn\r\n\r\n'+line+'\r\n\r\nDusk 🌿';
    for(const back of [false,true]){
      await p.evaluate(({text,back})=>{
        loadFile({name:'Dawn.md',text});
        draw(state.text.indexOf('sunrise')+(back?7:0));
      },{text,back});
      const short=await select(back,'sunrise');
      assert.equal(await p.evaluate(()=>serialized()),text.replace(short,''));
      await k.press('Meta+z');
      assert.equal(await p.evaluate(()=>serialized()),text);
      assert.deepEqual(await read(),[short,back?'backward':'forward',false]);
    }
  }
  const {point,place,changed,undo}=await macAway(p,k,q);
  for(const back of [false,true]){
    await place(point('North shore',back?5:0));
    const short=await select(back,'North');
    await changed('North shore','North shore'.replace(short,''));
    await undo();
  }
},{width:830,height:760});
console.log('Mac source round trips preserve the moving edge of forward and backward selections, including disk windows');
