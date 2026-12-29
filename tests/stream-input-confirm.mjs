import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {pendingSelection} from './support/pending-input.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(12000);
  const select=pendingSelection(p,q);
  const dispatch=(type,data,options={})=>p.evaluate(({type,data,options})=>{
    const field=document.getElementById('stream-selection');
    if(!field)throw Error('selection retired before input');
    const event=type.startsWith('composition')?new CompositionEvent(type,{data,bubbles:true}):
      new InputEvent(type,{data,inputType:'insertText',bubbles:true,cancelable:false,...options});
    return field.dispatchEvent(event);
  },{type,data,options});
  const start=value=>dispatch('beforeinput',value);
  const finish=value=>dispatch('input',value);
  const release=()=>p.evaluate(()=>release());
  async function verify(value){
    await p.waitForFunction(()=>dirty&&!streamInput.pending&&downloads.length===1);
    assert.ok(await p.evaluate(async value=>await exact(value)&&await exact(value,downloads[0]),value),
      'both editor and download must contain exactly '+value);
    await k.press('Control+z');await p.waitForFunction(()=>!dirty&&!!streamSelection.current?.data);
    assert.ok(await p.evaluate(()=>exact(null)));
  }
  await select();
  for(const value of ['书🌿','书🌿']){assert.ok(await start(value));await finish(value)}
  await k.press('Control+s');await release();await verify('书🌿书🌿');

  // The old range can become ready *between* proposal and commitment.
  // No earlier text or save may consume the sink first.
  for(const prior of ['','先']){
    await select(true);
    if(prior)await k.insertText(prior);
    await start('候选');await k.press('Control+s');await release();
    await p.waitForFunction(()=>!!streamSelection.current?.data||dirty);
    assert.ok(await p.evaluate(()=>streamInput.pending&&!dirty&&!downloads.length&&exact(null)));
    await finish('确认');
    await verify(prior+'确认');
  }

  await select();
  await start('取消');await k.press('Control+s');await k.press('Control+z');
  await finish('取消');await release();
  await p.waitForFunction(()=>!!streamSelection.current?.data);
  assert.ok(await p.evaluate(()=>!streamInput.pending&&!dirty&&!downloads.length&&exact(null)));

  // An empty confirmation must not turn a first proposal into deletion.
  await select();await start('预填');await release();
  await p.waitForFunction(()=>!!streamSelection.current?.data);
  await finish('');
  assert.ok(await p.evaluate(()=>!streamInput.pending&&!dirty&&exact(null)));

  // The sink is reused. An old input must not land on a new selection.
  await start('旧');await k.press('Control+s');
  await p.evaluate(()=>streamSelection.select({page:0,offset:0},{page:0,offset:1}));
  await finish('旧');
  assert.ok(await p.evaluate(()=>!streamInput.pending&&!dirty&&!downloads.length&&exact(null)));
  await start('新');await finish('新');
  assert.ok(await p.evaluate(()=>dirty&&state.text.startsWith('新😀甲')));

  await select();
  await start('拟');await k.press('Control+s');
  await p.evaluate(()=>{window.failRead=true;release()});
  await p.waitForFunction(()=>!!streamSelection.current?.reason);
  assert.equal(await q('#stream-input-recovery').count(),0);
  await finish('留');
  const panel=q('#stream-input-recovery');
  assert.equal(await panel.locator('textarea').inputValue(),'留');
  assert.ok(await p.evaluate(()=>!dirty&&!downloads.length&&exact(null)));
  await panel.getByRole('button',{name:'关闭',exact:true}).click();

  await select();
  await dispatch('compositionstart','组');
  for(const type of ['beforeinput','input'])await dispatch(type,'组',{isComposing:true});
  assert.ok(await p.evaluate(()=>composing&&!streamInput.pending&&!dirty));
  await dispatch('compositionend','组');
  await dispatch('input','组',{inputType:'insertCompositionText'});
  // A later, deliberately identical plain insert must not be deduplicated.
  await start('组');await finish('组');
  assert.equal(await dispatch('beforeinput','尾',{cancelable:true}),false);
  await k.press('Control+s');await release();await verify('组组尾');
});
console.log('Non-cancelable text commits only on input, survives interleaved reads, and respects IME and undo');
