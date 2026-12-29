import {test} from './browser.mjs';
import assert from 'node:assert/strict';
for(const large of [false,true])await test(async(p,k,f,q)=>{
  const first='前段🪐',second='👩‍💻后段';
  const body='\ufeff'+first+'\r\n\r\n\n'+second+'\n\n尾段';
  await p.evaluate(async({body,large})=>{
    if(large)await webOpen(new File([body,'\n\n其他段落'.repeat(190000)],'长文稿.md'));
    else loadFile({name:'稿.md',text:body});
  },{body,large});
  const text=()=>p.evaluate(()=>state.large?flow.store.pieces[0].raw.slice(0,64):serialized());
  const target=async index=>{
    await q('#paper p').nth(index).click();
    await f.evaluate((n,at)=>n.setSelectionRange(at,at),index?0:first.length);
  };
  for(const backward of [false,true]){
    await target(+backward);
    await k.press(backward?'Backspace':'Delete');
    assert.equal(await f.inputValue(),first+second);
    assert.equal(await f.evaluate(n=>n.selectionStart),first.length);
    assert((await text()).startsWith('\ufeff'+first+second+'\n\n尾段'));
    await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&!!active?.field);
    assert((await text()).startsWith(body));
    assert.equal(await f.inputValue(),backward?second:first);
    assert.equal(await f.evaluate(n=>n.selectionStart),backward?0:first.length);
    await k.press('Control+y');await p.waitForFunction(()=>dirty&&!!active?.field);
    assert.equal(await f.inputValue(),first+second);
    await k.press('Control+z');await p.waitForFunction(()=>!dirty&&!!active?.field);
    await k.press('Escape');
  }
  await target(0);
  await f.evaluate(n=>n.dispatchEvent(new InputEvent('beforeinput',{inputType:'deleteContentForward',bubbles:true,cancelable:true})));
  assert.equal(await f.inputValue(),first+second);
});
console.log('Join paragraphs from either edge with exact undo, forward delete, virtual positions, Unicode and mixed endings');
