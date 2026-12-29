// Exercise the Web reader without allocating a multi-GiB file or opening
// a browser. Every source byte request is observable at the Blob boundary.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const size=2**32+18*65536+7,anchor=2**32;
const reads=[],encoder=new TextEncoder();
const marks=[
  [0,'\ufeff开头'],[anchor-65536-1,'\r\n'],[anchor-3,'🌏'],
  [anchor+65536-1,'界'],[anchor+2*65536-1,'\r\n'],[size-7,'结尾\n']
].map(([i,s])=>[i,encoder.encode(s)]);
function span(start,end){
  const bytes=new Uint8Array(end-start).fill(97);
  for(const [at,mark] of marks)for(let i=0;i<mark.length;i++){
    if(at+i>=start&&at+i<end)bytes[at+i-start]=mark[i];
  }
  return bytes;
}
const source={
  name:'稀疏源.md',size,
  arrayBuffer(){throw Error('Unexpected full file read')},
  slice(start,end){
    end=Math.min(end,size);
    assert.ok(start>=0&&end>=start&&end-start<=16*65536+5);
    return {async arrayBuffer(){
      reads.push([start,end]);
      return span(start,end).buffer;
    }};
  }
};
const code=['pages','stream-store'].map(name=>
  readFileSync(new URL('../ui/'+name+'.js',import.meta.url),'utf8')).join('\n');
const {PAGE,readWebPage,readWebPages,createStreamStore}=runInNewContext(
  code+'\n;({PAGE,readWebPage,readWebPages,createStreamStore})',
  {browserFile:source,desktop:false,Uint8Array,TextDecoder}
);
const first=await readWebPage(source,0);
assert.deepEqual(reads,[[0,PAGE+1]]);
assert.ok(first.text.startsWith('\ufeff开头'));
const edits=new Map(),store=createStreamStore(first,edits);
assert.equal(store.total,Math.ceil(size/PAGE));
const frames=new Map(),begin=anchor/PAGE-1;
const pages=await store.fetch(begin,16,frames);
assert.deepEqual(reads.at(-1),[anchor-PAGE-4,anchor+15*PAGE+1]);
assert.equal(reads.length,2);
assert.equal(frames.size,16);
assert.equal(new Set(Array.from(frames.values(),f=>f.body.buffer)).size,1);
assert.equal(pages[0].offset,anchor-PAGE-1);
assert.equal(pages[1].offset,anchor-3);
assert.equal(pages[2].offset,anchor+PAGE-1);
assert.equal(pages[3].offset,anchor+2*PAGE-1);
for(const [i,page] of pages.entries()){
  assert.ok(!Object.hasOwn(page,'body')&&!Object.hasOwn(page,'buffer'));
  if(i)assert.equal(page.offset,pages[i-1].next);
  assert.equal(encoder.encode(page.text).length,page.next-page.offset);
}
assert.equal(pages.map(p=>p.text).join(''),
  new TextDecoder().decode(span(pages[0].offset,pages.at(-1).next)));
frames.clear();
await store.fetch(begin+4,12);
assert.equal(reads.length,2,'recent twelve pages should still be cached');
await store.fetch(begin+3,1);
assert.equal(reads.length,3,'the thirteenth page should have been evicted');
const last=(await store.fetch(store.total-1,1))[0];
assert.equal(last.next,size);
assert.equal(last.text,'结尾\n');
edits.set(last.page,{text:'更新后的结尾🌟\r\n'});
assert.equal(store.bind([last]),'更新后的结尾🌟\n');
assert.equal(last.text,'结尾\n');
const before=reads.length;
for(const [i,n] of [[-1,1],[0,17],[1.5,2],[0,0],[Number.MAX_SAFE_INTEGER,1],[store.total-1,2]])
  await assert.rejects(readWebPages(source,i,n),/范围/);
for(const size of [NaN,2**53,12.5])
  await assert.rejects(readWebPages({...source,size},0,1),/范围/);
assert.equal(reads.length,before);

// Missing just the look-ahead byte must not turn one CRLF into two line
// breaks. A read failing this check must not populate a scanner or the cache.
let fail=true;
const truncated={...source,slice:(a,b)=>source.slice(a,Math.min(size,b)-(fail?1:0))};
const read=(i,n,frames)=>readWebPages(truncated,i,n,frames);
const retry=createStreamStore(first,new Map(),read);
const split=anchor/PAGE+1;
await assert.rejects(retry.fetch(split,1,frames),/不完整/);
await assert.rejects(retry.fetch(store.total-1,1,frames),/不完整/);
assert.equal(frames.size,0);
fail=false;
const [intact]=await retry.fetch(split,1,frames);
assert.equal(intact.next,anchor+2*PAGE-1);
assert.ok(!intact.text.endsWith('\r'));
assert.equal(frames.size,1);
console.log('Web page reads preserve UTF-8, CRLF, bounded batches and retryable short reads beyond 4 GiB');
