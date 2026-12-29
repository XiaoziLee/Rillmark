import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,_f,q)=>{
  p.setDefaultTimeout(15000);
  for(const raw of [true,false]){
    if(!raw){await p.reload();await q('body[data-ready]').waitFor()}
    await p.evaluate(async raw=>{
      const source='\ufeff'+'x'.repeat(45*65536);
      await webOpen(new File([source],'连续重复文本.md'));
      state.raw=raw;
      await flow.jump({page:16,offset:345});
      const at=16*65536-3+345;
      window.exact=async inserted=>{
        const data=await patchedWebDocument(browserFile,sortedPatches()).arrayBuffer();
        return new TextDecoder('utf-8',{ignoreBOM:true}).decode(data)===
          source.slice(0,1+at)+inserted+source.slice(1+at);
      };
    },raw);
    async function check(offset,value){
      await p.waitForFunction(()=>!!active?.field&&!flow.reading);
      const snapshot=await p.evaluate(async value=>[flow.cursor(),await exact(value),dirty],value);
      assert.deepEqual(snapshot,[{page:16,offset},true,!!value],(raw?'source ':'live ')+value);
    }
    await check(345,'');
    await k.type('xx');await check(347,'xx');
    await k.press('Control+z');await check(345,'');
    await k.press('Control+y');await check(347,'xx');
    await k.press('Backspace');await check(346,'x');
    await k.press('Control+z');await check(347,'xx');
    await k.press('Control+y');await check(346,'x');
    await k.press('Delete');await check(346,'');
    await k.press('Control+z');await check(346,'x');
    await k.press('Control+y');await check(346,'');
    // Identical characters can conceal drift. A distinct insertion at
    // the restored caret must land on the exact intended source byte.
    await k.insertText('证😀');
    assert.ok(await p.evaluate(async()=>{
      const data=await patchedWebDocument(browserFile,sortedPatches()).arrayBuffer();
      const body=new TextDecoder().decode(data);
      return body.indexOf('证😀')===16*65536-3+346&&body.length===45*65536+3;
    }));
    await k.press('Control+z');await check(346,'');
  }
});
console.log('Undo and redo retain real typed, backward and forward deletion positions in one repeated line');
