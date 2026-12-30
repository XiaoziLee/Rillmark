import {test} from './browser.mjs';
import {macStreamProse} from './helpers/mac-stream-prose.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(12000);
  const full='Bright morning\n\n'.repeat(4096*32);
  assert.equal(full.length,2*1024*1024);
  const raw=full+'🌱 after the rain\n\n'+'North bank\n\n'.repeat(5700);
  const {select,ready}=await macStreamProse(p,k,q,raw,34);
  const anchor={page:0,offset:0},focus={page:32,offset:0};
  await p.evaluate(at=>flow.jump(at,at,false),focus);
  await select(anchor,focus);
  const verify=async()=>{
    await ready();
    assert.deepEqual(await p.evaluate(()=>{
      const s=streamSelection.current;
      return [s.anchor,s.focus,s.data.text.length,dirty,pageEdits.size];
    }),[anchor,focus,full.length,false,0]);
  };
  await verify();
  for(const key of ['Backspace','Delete','type']){
    // The first key crosses the byte limit by one four-byte grapheme.
    // The next native event must not act on the previous 2 MiB range.
    await k.press('Shift+ArrowRight');
    assert.deepEqual(await p.evaluate(()=>{
      const s=streamSelection.current;
      return [s.focus,!!s.data,s.reason?.includes('2 MiB'),document.activeElement.id];
    }),[{page:32,offset:2},false,true,'stream-selection']);
    if(key==='type'){
      await k.insertText('保留我的输入');
      assert.equal(await q('#stream-input-recovery textarea').inputValue(),'保留我的输入');
      await q('#stream-input-recovery button').click();
    }else await k.press(key);
    assert.deepEqual(await p.evaluate(()=>[dirty,pageEdits.size,streamInput.pending]),[false,0,false]);
    await k.press('Shift+ArrowLeft');
    await verify();
  }
});
