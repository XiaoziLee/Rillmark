import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {startPreedit} from './helpers/preedit.mjs';

await test(async(p,k,f,q)=>{
  const warns=()=>p.evaluate(()=>{
    const request=new Event('beforeunload',{cancelable:true});
    return !dispatchEvent(request);
  });
  assert.equal(await warns(),false);
  const {compose,commit}=await startPreedit(p);
  await f.click();await compose('wen');
  assert.ok(await p.evaluate(()=>composing&&!dirty));
  assert.ok(await warns());
  await p.evaluate(()=>webOpen(new File(['新稿'],'新稿.md')));
  assert.ok(await p.evaluate(()=>composing&&!dirty&&state.name!=='新稿.md'));
  await commit('文');
  assert.ok(await warns());
  assert.equal(await f.inputValue(),'文');
  await k.press('Control+z');
  assert.equal(await warns(),false);
  await p.evaluate(()=>webOpen(new File(['开头\r\n\r\n','大文件\n\n'.repeat(270000)],'大稿.md')));
  await k.press('Control+Home');await f.waitFor();
  assert.equal(await warns(),false);
  await compose('zi');
  assert.ok(await p.evaluate(()=>composing&&!dirty&&state.large));
  assert.ok(await warns());
  await commit('字');
  const edited=await p.evaluate(()=>pageEdits.get(0).text);
  assert.ok(edited.startsWith('字开头\r\n'));
  assert.ok(await warns());
  // The actual browser dialog needs trusted user activation. The headless
  // WebKit/Gecko API does not consistently surface it to Playwright.
  if(p.context().browser().browserType().name()==='chromium'){
    await k.press('End');
    const seen=p.waitForEvent('dialog');
    const navigation=p.reload({timeout:10000}).catch(()=>null);
    const dialog=await seen;
    assert.equal(dialog.type(),'beforeunload');
    await dialog.dismiss();
    await navigation;
    assert.equal(await p.evaluate(()=>pageEdits.get(0).text),edited);
    assert.ok(await warns());
  }
  // Blurring a block for a browser prompt can return it to reading mode.
  await k.press('Control+Home');await f.waitFor();
  assert.ok((await f.inputValue()).startsWith('字开头'));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty);
  assert.equal(await warns(),false);
  await p.evaluate(()=>{
    window.showSaveFilePicker=()=>new Promise(resolve=>{window.abandon=()=>resolve(null)});
    void webCopy.save();
  });
  assert.ok(await warns());
  await p.evaluate(()=>abandon());
  await p.waitForFunction(()=>!webCopy.busy);
  assert.equal(await warns(),false);
  await p.evaluate(()=>{
    const progress=document.createElement('dialog');
    progress.id='stream-export-progress';
    document.body.append(progress);
    progress.showModal();
  });
  assert.ok(await warns());
  await p.evaluate(()=>document.getElementById('stream-export-progress').close());
  assert.equal(await warns(),false);
});
console.log('Web unload protects marked text, large edits, pending copies and active export, then clears on undo');
