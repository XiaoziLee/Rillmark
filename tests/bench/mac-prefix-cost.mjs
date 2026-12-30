// Compare the same context request with/without formula hints. Reopen the
// same temporary file between trials, clearing only Rillmark's checkpoints.
// This measures the Rust worker, separate from disk writes and WebKit.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {resolve} from 'node:path';

const [binary='native/target/debug/examples/document_io',mib='64']=process.argv.slice(2);
assert.ok(['64','256','1024'].includes(mib));
const page=65536,bytes=Number(mib)*1048576,gap=(bytes-4*page)/2;
const fill=(start='',end='')=>start+'z'.repeat(page-start.length-end.length-4)+'\r\n\r\n'+end;
const parts=[fill('$$a$$\r\n','~~~text\r\n'),fill('~~~\r\n','$$\r\nx\\lab')+fill('el{middle}\r\n$$\r\n'),fill('$$y$$\r\n')];
const gaps=[gap,gap];
const child=spawn(resolve(binary),[],{stdio:['pipe','pipe','inherit']});
const done=once(child,'exit');
const lines=createInterface({input:child.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
async function send(body){
  child.stdin.write(JSON.stringify(body)+'\n');
  const row=await lines.next();
  assert.ok(!row.done);
  const data=JSON.parse(row.value);
  assert.equal(data.failure,undefined);
  return data;
}
try{
  assert.equal((await send({op:'initBands',parts,gaps})).size,bytes);
  const first=bytes/page-3;
  const results=[];
  let reference;
  for(const withMath of [false,true,true,false,true,false,false,true]){
    const {documentId}=await send({op:'open'});
    const start=performance.now();
    const {pages}=await send({op:'readIndex',first,count:1,documentId,id:documentId,withMath});
    const elapsed=Math.round(performance.now()-start);
    const rows=withMath?pages.rows:pages;
    reference??=rows;
    assert.deepEqual(rows,reference);
    assert.equal(rows[0].page,first);
    assert.equal(rows[0].offset,first*page);
    if(withMath){
      assert.equal(pages.math.cursor.nextPage,first);
      const mid=bytes/page/2;
      assert.deepEqual(pages.math.candidates.map(r=>r.page),[0,mid-1,mid]);
    }
    results.push({withMath,ms:elapsed});
  }
  assert.deepEqual(await send({op:'checkBands',parts,gaps}),{length:bytes,firstDifference:null});
  console.log(JSON.stringify({bytes,results}));
}finally{
  child.stdin.end();
  assert.equal((await done)[0],0);
}
