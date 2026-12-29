import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.nativeNumberFormat=Number.prototype.toLocaleString;
    window.numberCalls=0;
    Number.prototype.toLocaleString=function(...args){
      if(args[0]==='zh-CN')numberCalls++;
      return nativeNumberFormat.apply(this,args);
    };
  });
  await p.reload();
  await p.waitForSelector('body[data-ready]');
  assert.equal(await q('#count').textContent(),'0 字');
  assert.equal(await p.evaluate(()=>numberCalls),0);
  const result=await p.evaluate(()=>{
    const counts=[0,1,8,99,100,999,1000,1024,1234567,1024**3,Number.MAX_SAFE_INTEGER];
    for(let i=1;i<16;i++){
      counts.push(10**i-1,10**i,10**i+1);
    }
    const mismatch=counts.filter(n=>formatDocumentCount(n)!==nativeNumberFormat.call(n,'zh-CN'));
    loadFile({name:'字数.md',text:'京'.repeat(4302)});
    return {mismatch,calls:numberCalls,real:document.querySelector('#count').textContent};
  });
  assert.deepEqual(result,{mismatch:[],calls:0,real:'4,302 字'});
  const fallback=await p.evaluate(()=>{
    const compare=fn=>{try{return ['value',fn()]}catch(error){return ['error',error.name,error.message]}};
    return [-0,-3,-3010,0.5,999.9,Number.MAX_SAFE_INTEGER+1,NaN,Infinity,-Infinity,42n,
      null,undefined,{},'3',{toLocaleString(){throw new RangeError('fixture')}}].map(n=>[
        compare(()=>formatDocumentCount(n)),compare(()=>n.toLocaleString('zh-CN'))
      ]);
  });
  for(const [actual,expected] of fallback)assert.deepEqual(actual,expected);
  await k.press('Control+Home');
  assert.equal(await q('#count').textContent(),'4,302 字');
});
console.log('Initial integer counts avoid Intl and retain zh-CN grouping, negative zero and error behavior');
