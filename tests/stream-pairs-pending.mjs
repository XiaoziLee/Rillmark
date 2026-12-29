import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {pendingSelection} from './support/pending-input.mjs';

await test(async(p,k,_f,q)=>{
  p.setDefaultTimeout(12000);
  const select=pendingSelection(p,q);
  async function start(raw=false){
    await select(raw);
    await p.evaluate(()=>{
      Object.assign(pairSettings,{markup:true,quote:true,bracket:true});
      window.inner='甲\r\n'+'a'.repeat(6*65536-new TextEncoder().encode('\ufeff前😀甲\r\n').length)+'末尾';
    });
  }
  const ready=()=>p.waitForFunction(()=>!!streamSelection.current?.data&&!flow.reading&&!streamInput.pending);
  const finish=async()=>{
    await k.press('Control+s');
    assert.ok(await p.evaluate(()=>streamInput.pending&&!dirty&&!downloads.length));
    await p.evaluate(()=>release());
    await p.waitForFunction(()=>dirty&&!streamInput.pending&&downloads.length===1);
  };
  const body=async value=>{
    assert.ok(await p.evaluate(async value=>{
      const content=value??'[**'+inner+'**]';
      return await exact(content)&&await exact(content,downloads[0]);
    },value));
  };
  await start();
  await k.type('[**');
  await finish();await ready();await body();
  assert.ok(await p.evaluate(()=>streamSelection.current.span.direction==='backward'&&
    streamSelection.current.data.text===inner.replace('\r\n','\n')&&pageEdits.size===2));
  await k.press('Control+z');await ready();
  assert.ok(await p.evaluate(()=>!dirty&&exact(null)));
  await k.press('Control+y');await ready();await body();

  // This time the selected text has already been replaced when the next
  // marker arrives. It is typed literally, inside the existing wrapper.
  await start(true);await k.type('[ab*');await finish();await body('[ab*]');
  await k.type('z');
  assert.ok(await p.evaluate(()=>exact('[ab*z]')));

  // Confirm an irrevocable key only after the slow read has completed.
  await start();
  const event=(type,data,inputType='insertText')=>p.evaluate(({type,data,inputType})=>{
    const field=document.getElementById('stream-selection');
    field.dispatchEvent(type.startsWith('composition')?new CompositionEvent(type,{data,bubbles:true}):
      new InputEvent(type,{bubbles:true,cancelable:false,data,inputType}));
  },{type,data,inputType});
  await event('beforeinput','_');
  await k.press('Control+s');
  await p.evaluate(()=>release());
  await p.waitForFunction(()=>!!streamSelection.current?.data);
  assert.ok(await p.evaluate(()=>!dirty&&streamInput.pending&&!downloads.length));
  await event('input','《');await ready();
  assert.ok(await p.evaluate(()=>downloads.length===1&&exact('《'+inner+'》',downloads[0])));

  // Input methods and clipboard payloads can also commit a single marker.
  // They replace text normally and must not be interpreted as pair keys.
  for(const kind of ['ime','paste','off','literal']){
    await start();
    if(kind==='ime'){
      await event('compositionstart','');
      await event('beforeinput','[','insertCompositionText');
      await event('compositionend','[');
      await event('input','[','insertCompositionText');
    }else if(kind==='paste'){
      await p.evaluate(()=>{
        const e=new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:new DataTransfer()});
        e.clipboardData.setData('text/plain','[');
        document.activeElement.dispatchEvent(e);
      });
    }else{
      if(kind==='off')await p.evaluate(()=>{pairSettings.bracket=false});
      await k.type(kind==='off'?'[':']');
    }
    await finish();await body(kind==='literal'?']':'[');
  }
  await start();await k.type('=');await k.press('Control+s');await k.press('Control+z');
  await p.evaluate(()=>release());await ready();
  assert.ok(await p.evaluate(()=>!dirty&&!downloads.length&&exact(null)));
  await start();await k.type('=');await k.press('Control+s');
  await p.evaluate(()=>{window.failRead=true;release()});
  await p.waitForFunction(()=>!!streamSelection.current?.reason&&!streamInput.pending);
  assert.ok(await p.evaluate(()=>!dirty&&!downloads.length&&!streamInput.recovering&&exact(null)));
});
console.log('Queued pairs wait for input confirmation and preserve IME, clipboard, cancellation and save boundaries');
