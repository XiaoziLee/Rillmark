import {pendingSelection} from './support/pending-input.mjs';
import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(10000);
  const select=pendingSelection(p,q);
  const panel=q('#stream-input-recovery');
  const retry=panel.getByRole('button',{name:'重读并应用',exact:true});
  const close=panel.getByRole('button',{name:'关闭',exact:true});
  const text='一次🌱e\u0301';
  async function failed(raw){
    await select(raw);
    await k.insertText(text);await k.press('Control+s');
    await p.evaluate(()=>{window.failRead=true;release()});
    await panel.waitFor();
    assert.equal(await retry.count(),1);
    assert.ok(await p.evaluate(()=>!dirty&&!downloads.length&&exact(null)));
  }
  for(const raw of [false,true]){
    await failed(raw);
    await retry.click();
    await p.waitForFunction(()=>document.querySelector('#stream-input-recovery p').textContent.includes('再次读取失败'));
    assert.equal(await panel.locator('textarea').inputValue(),text);
    assert.ok(await p.evaluate(()=>!dirty&&!downloads.length&&exact(null)));
    await p.evaluate(()=>{window.failRead=false});
    await retry.click();await panel.waitFor({state:'detached'});
    assert.ok(await p.evaluate(value=>dirty&&!streamInput.pending&&!downloads.length&&
      document.activeElement===active?.field&&exact(value),text),'one replacement without a stale download');
    await k.press('Control+s');await p.waitForFunction(()=>downloads.length===1);
    assert.ok(await p.evaluate(value=>exact(value,downloads[0]),text));
    await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&streamSelection.current?.data);
    assert.ok(await p.evaluate(()=>streamSelection.current.span.direction==='backward'&&exact(null)));
    await k.press('Control+Shift+z');
    await p.waitForFunction(()=>dirty);
    assert.ok(await p.evaluate(value=>exact(value),text));
  }

  await select();
  await p.evaluate(()=>{
    const target=document.activeElement;
    target.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:'yi'}));
    window.failRead=true;release();
  });
  await p.waitForFunction(()=>!!streamSelection.current?.reason);
  await p.evaluate(value=>{
    document.activeElement.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:value}));
    window.failRead=false;
  },text);
  await retry.click();await panel.waitFor({state:'detached'});
  assert.ok(await p.evaluate(value=>dirty&&!downloads.length&&exact(value),text));

  await select();
  await p.evaluate(()=>{
    streamSelection.select({page:0,offset:1},{page:0,offset:999999});
    streamInput.replace('保留');
  });
  await panel.waitFor();
  assert.equal(await retry.count(),0,'an invalid range must not offer a fetch retry');
  await close.click();
  await panel.waitFor({state:'detached'});

  for(const change of ['close','selection','readonly']){
    await failed(false);
    await p.evaluate(()=>{
      window.failRead=false;
      const store=flow.store,read=store.fetch;
      store.fetch=async(...args)=>{
        await new Promise(resolve=>window.unblock=resolve);
        const records=await read(...args);
        window.returned=true;
        return records;
      };
    });
    await retry.click();await p.waitForFunction(()=>!!window.unblock);
    assert.equal(await retry.isDisabled(),true);
    if(change==='close')await close.click();
    await p.evaluate(change=>{
      if(change==='selection')streamSelection.clear();
      if(change==='readonly')state.readOnly=true;
      unblock();
    },change);
    await p.waitForFunction(()=>window.returned);
    if(change!=='close'){
      await p.waitForFunction(()=>document.querySelector('#stream-input-recovery p').textContent.includes('已变化'));
      assert.equal(await panel.locator('textarea').inputValue(),text);
      await close.click();
    }
    await panel.waitFor({state:'detached'});
    assert.ok(await p.evaluate(()=>!dirty&&!downloads.length&&!pageEdits.size&&exact(null)));
  }
});
console.log('Failed reads can retry the original selection once without reviving a save or writing to a stale destination');
