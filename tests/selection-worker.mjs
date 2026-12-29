import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async p=>{
  const result=await p.evaluate(async()=>{
    const urls=[],counts=[],stopped=[];
    const Native=window.Worker;
    let switchNow;
    const started=new Promise(resolve=>switchNow=resolve);
    window.Worker=class extends Native{
      constructor(url){super(url);urls.push(url)}
      postMessage(...args){super.postMessage(...args);switchNow()}
      terminate(){stopped.push(true);super.terminate()}
    };
    const text='河流与晨光。\n\n'.repeat(12000);
    const count=word=>new Promise(resolve=>selectedStats.read(word,stats=>{
      counts.push(stats.words);resolve(stats.words);
    }));
    const retry=count(text);
    await Promise.race([started,retry]);
    // Cancel after construction, before WebKit delivers the first result.
    const second=await count(text+' second');
    const third=await count(text+' third word');
    const expected=[text+' second',text+' third word'].map(value=>call({op:'stats',text:value}).words);
    return {instances:urls.length,urls:new Set(urls).size,stopped:stopped.length,counts,second,third,expected};
  });
  assert.deepEqual([result.instances,result.urls,result.stopped],[3,1,3]);
  assert.deepEqual([result.second,result.third],result.expected);
  assert.deepEqual(result.counts,result.expected);
});
console.log('Rapid large selections share only the program URL, stop every worker and discard stale counts');
