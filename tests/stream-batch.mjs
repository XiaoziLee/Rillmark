import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async p=>{
  const result=await p.evaluate(async()=>{
    const text='\ufeff'+'a'.repeat(PAGE-4)+'🌕'+'b'.repeat(PAGE-4)+'\r\n'+
      'c'.repeat(PAGE-2)+'\r'+'\ufeff中\n末尾';
    const file=new File([text],'跨界.md'),slice=file.slice.bind(file),reads=[];
    file.slice=(from,end)=>{reads.push([from,end]);return slice(from,end)};
    const rows=await readWebPages(file,0,4);
    if(rows.map(r=>r.text).join('')!==text)throw Error('lost UTF-8, CRLF or embedded BOM');
    for(const [i,r] of rows.entries()){
      if(i&&r.offset!==rows[i-1].next)throw Error('discontinuous batch');
      const single=await readWebPage(file,i);
      if(JSON.stringify(r)!==JSON.stringify(single))throw Error('inconsistent page context');
    }
    const rejected=[];
    for(const [first,n] of [[0,0],[0,17],[-1,1],[1,4],[0,1.5]]){
      try{await readWebPages(file,first,n);rejected.push(false)}catch{rejected.push(true)}
    }
    const invalid=new File([new Uint8Array([65,0xff,66])],'invalid.md');
    try{await readWebPages(invalid,0,1);rejected.push(false)}catch{rejected.push(true)}
    browserFile=file;
    reads.length=0;
    const store=createStreamStore(rows[0]);
    const full=await store.fetch(0,4);
    const cached=await store.fetch(1,2);
    return {rejected,reads,bytes:file.size,seams:rows.map(r=>r.offset),
      afterCR:rows[3].leftCR,cached:cached[0]===full[1]&&cached[1]===full[2]};
  });
  assert.deepEqual(result.rejected,Array(6).fill(true));
  assert.deepEqual(result.seams,[0,65535,131071,196608]);
  assert.ok(result.afterCR&&result.cached);
  assert.deepEqual(result.reads,[[65532,result.bytes+1]]);
});
console.log('one contiguous read preserves UTF-8, CRLF, adjacent flags, cached pages and range validation');
