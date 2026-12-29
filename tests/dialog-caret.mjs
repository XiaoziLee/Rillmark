import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    Object.defineProperty(navigator,'platform',{value:'MacIntel'});
    window.ipc={postMessage(){}};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(()=>rillNative({type:'opened',name:'词组.md',size:0,text:'',documentId:7}));
  await f.fill('read this word');
  for(const [name,button] of [['guide','.guide-top button'],['code','[type=button]'],
    ['code','[type=submit]'],['mac','#mac-close'],['proof','#proof-close']]){
    for(const how of ['click','escape','native']){
      const label=[name,button,how].join(' ');
      const result=await p.evaluate(async({name,button,how})=>{
        const f=active.field;
        f.focus();f.setSelectionRange(10,14,'backward');
        ({guide:editorGuide,code:codePreferences,mac:macSpelling,proof:offlineProof})[name].open();
        const d=document.querySelector('dialog[open]');
        const closed=new Promise(resolve=>d.addEventListener('close',resolve,{once:true}));
        if(how==='click')d.querySelector(button).click();
        else if(how==='native'||d.dispatchEvent(new Event('cancel',{cancelable:true})))d.close();
        const selection=()=>[document.activeElement===f,f.selectionStart,f.selectionEnd,f.selectionDirection];
        const before=selection();
        const other=document.body.appendChild(document.createElement('input'));
        f.focus();f.setSelectionRange(0,4,'backward');
        if(how==='native')other.focus();
        await closed;
        const after=selection();
        other.remove();
        return {before,after};
      },{name,button,how});
      if(how!=='native')assert.deepEqual(result.before,[true,10,14,'backward'],label);
      assert.deepEqual(result.after,[how!=='native',0,4,'backward'],label);
      await f.focus();await k.insertText('choose');
      assert.equal(await f.inputValue(),'choose this word',label);
      await k.press('Control+z');assert.equal(await f.inputValue(),'read this word',label);
    }
  }
});
console.log('Selection and focus changes after guide, code and spelling dismissals survive queued close events');
