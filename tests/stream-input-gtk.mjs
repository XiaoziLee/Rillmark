import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {pendingSelection} from './support/pending-input.mjs';

// Replay WebKitGTK 2.44's Ctrl+Shift+U 9996 Enter sequence on the
// off-window selection sink. The Ubuntu XTest run checks trusted events.
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(12000);
  const select=pendingSelection(p,q);
  const panel=q('#stream-input-recovery');
  async function preedit(){
    await p.evaluate(()=>{
      const target=document.getElementById('stream-selection');
      const composition=(type,data)=>target.dispatchEvent(new CompositionEvent(type,{bubbles:true,data}));
      function input(inputType,data,isComposing=true){
        for(const type of ['beforeinput','input'])target.dispatchEvent(new InputEvent(type,{
          inputType,isComposing,bubbles:true,data,cancelable:false
        }));
      }
      window.submit=(value,marked=true)=>{
        input('deleteCompositionText',null);
        composition('compositionend','');
        if(value){
          input('deleteCompositionText',null,marked);
          input('insertFromComposition',value,marked);
          composition('compositionend',value);
        }
      };
      input('deleteByComposition',null,false);
      composition('compositionstart','u');
      for(const part of ['u','u9','u99','u999','u9996'])input('insertCompositionText',part);
    });
  }

  for(const marked of [true,false]){
    await select();await preedit();
    assert.ok(await p.evaluate(()=>composing&&!streamInput.pending&&!dirty&&exact(null)));
    await p.evaluate(()=>{window.failRead=true;release()});
    await p.waitForFunction(()=>!!streamSelection.current?.reason);
    await p.evaluate(marked=>submit('首',marked),marked);
    await panel.waitFor();
    assert.equal(await panel.count(),1);
    assert.equal(await panel.locator('textarea').inputValue(),'首');
    assert.ok(await p.evaluate(()=>!dirty&&!streamInput.pending&&!composing&&!downloads.length&&exact(null)));
    await panel.getByRole('button',{name:'关闭',exact:true}).click();
  }
  for(const mode of ['loaded','delayed','queued','cancel']){
    await select(mode==='delayed');
    if(mode==='queued'){
      await k.insertText('先');await k.press('Control+s');
    }
    if(mode==='loaded'){
      await p.evaluate(()=>release());await p.waitForFunction(()=>!!streamSelection.current?.data);
    }
    await preedit();
    assert.ok(await p.evaluate(()=>composing&&!dirty&&streamSelection.current&&exact(null)));
    if(mode!=='delayed'){
      await p.evaluate(()=>release());await p.waitForFunction(()=>!!streamSelection.current?.data);
    }
    await p.evaluate(cancel=>submit(cancel?'':'首'),mode==='cancel');
    if(mode==='delayed'){
      await k.press('Control+s');await p.evaluate(()=>release());
    }
    await p.waitForFunction(()=>!composing&&!streamInput.pending);
    if(mode==='cancel'){
      assert.ok(await p.evaluate(()=>!dirty&&!!streamSelection.current&&!downloads.length&&exact(null)));
      continue;
    }
    const expected=mode==='queued'?'先首':'首';
    assert.ok(await p.evaluate(text=>dirty&&exact(text),expected));
    if(mode==='queued'||mode==='delayed'){
      await p.waitForFunction(()=>downloads.length===1);
      assert.ok(await p.evaluate(text=>exact(text,downloads[0]),expected));
    }
    await k.press('Control+z');await p.waitForFunction(()=>!dirty);
    assert.ok(await p.evaluate(()=>streamSelection.current?.span.direction==='backward'&&exact(null)));
  }
});
console.log('GTK preedit deletion stays out of history, split composition end commits once, failed reads keep the first character');
