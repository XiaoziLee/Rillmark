import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async p=>{
  const result=await p.evaluate(async()=>{
    const calls=[],raw=i=>({page:i,text:i?'😀\r'+i:'\uFEFF一\r\n'});
    const edits=new Map([[1,{text:'改\r\n一'}]]);
    const store=createStreamStore({...raw(0),size:PAGE*24},edits,(first,count)=>{
      calls.push([first,count]);
      return Array.from({length:count},(_,i)=>raw(first+i));
    });
    const a=store.bind(await store.fetch(0,3));
    const points=[0,1,2,4,5,7,8,9].map(n=>store.point(n));
    const offsets=points.map(p=>store.local(p));
    const outside=store.local({page:10,offset:0});
    await store.fetch(1,3);
    await store.fetch(4,12);
    const b=store.bind(await store.fetch(0,2));
    const errors=[];
    for(const [first,count] of [[-1,1],[23,2],[1,17],[0,0]])
      try{await store.fetch(first,count)}catch(e){errors.push(e.message)}
    windowPending.set(52,{documentId:1,reject:()=>errors.push('stale'),resolve:()=>errors.push('bad')});
    window.rillNative({type:'windowData',id:52,documentId:1,pages:[]});
    return {a,b,calls,points,offsets,outside,errors};
  });
  assert.equal(result.a,'一\n改\n一😀\n2');
  assert.equal(result.b,'一\n改\n一');
  assert.equal(result.outside,null);
  assert.deepEqual(result.calls,[[1,2],[3,1],[4,12],[0,2]]);
  assert.deepEqual(result.offsets,[0,1,2,4,5,7,8,9]);
  assert.deepEqual(result.points[2],{page:1,offset:0});
  assert.deepEqual(result.points[5],{page:2,offset:2});
  assert.deepEqual(result.errors,[...Array(4).fill('超出文件范围'),'stale']);
});
console.log('bounded window IO, edit overlay and UTF-16 coordinate rebasing OK');
