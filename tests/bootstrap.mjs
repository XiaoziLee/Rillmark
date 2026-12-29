import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  assert.equal(await p.evaluate(async()=>{
    const original=WebAssembly.instantiateStreaming;
    const native=window.DecompressionStream;
    if(typeof native!=='function'||typeof original!=='function')return true;
    const bytes=Uint8Array.from([120,156,99,72,44,206,101,100,96,96,0,0,7,134,1,67]);
    try{
      WebAssembly.instantiateStreaming=()=>Promise.reject(new TypeError('stream unavailable'));
      const recovered=await unpackModule(bytes,8);
      window.DecompressionStream=class{constructor(){throw Error('unsupported format')}};
      return recovered.instance instanceof WebAssembly.Instance&&
        (await unpackModule(bytes,8)).instance instanceof WebAssembly.Instance;
    }finally{
      WebAssembly.instantiateStreaming=original;window.DecompressionStream=native;
    }
  }),true);
  for (const fallback of [false,true]){
    if(fallback){
      await p.addInitScript(()=>{
        Object.defineProperty(Uint8Array,'fromBase64',{value:undefined});
        Object.defineProperty(window,'DecompressionStream',{value:undefined});
      });
      await p.reload();
      await p.waitForSelector('body[data-ready]');
    }
    assert.deepEqual(await p.evaluate(()=>Array.from(readModule('AH+A/w=='))),[0,127,128,255]);
    await f.fill('# 加载成功');
    await k.press('Escape');
    assert.equal(await q('h1').innerText(),'加载成功');
  }
  assert.equal(await p.evaluate(()=>{
    try{unpackModule(new Uint8Array([1,2,3]),10);return false}
    catch(e){return e.message.includes('解压失败')}
  }),true);
  await p.addInitScript(()=>{
    window.startedBeforeBody=false;
    WebAssembly.instantiate=()=>{
      window.startedBeforeBody=!document.body;
      return Promise.reject(new Error('测试启动失败'));
    };
  });
  await p.reload();
  assert.ok(await p.evaluate(()=>window.startedBeforeBody));
  assert.match(await q('#paper').textContent(),/无法启动编辑器 · 测试启动失败/);
  assert.equal(await q('body[data-ready]').count(),0);
});
console.log('Direct and compatibility WASM decoders initialize working editors OK');
