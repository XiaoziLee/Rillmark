const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');
const rewrite=runInNewContext(readFileSync('ui/images-move-copies.js','utf8')+'\npictureBatchText',{Blob,LIMIT:64});
const source='开头🌕abc…efg末';
const local={start:4,end:7,raw:'abc',text:'本地'};
const other={start:8,end:11,raw:'efg',text:'嵌入'};

test('the first actual reference owns the caret, even when copied and moved entries are interleaved',()=>{
  const edits=[other,local];
  const result=rewrite(source,edits);
  assert.equal(result.caret,4);
  assert.equal(result.text,'开头🌕本地…嵌入末');
  assert.equal(edits[0],other);
});
test('stale, overlapping or unencodable rewrites are rejected together before a move',()=>{
  for(const invalid of [local,{...other,raw:'旧'},{...other,start:7},{...other,end:80},{...other,text:''}])
    assert.throws(()=>rewrite(source,[local,invalid]),/引用已变化/);
  assert.throws(()=>rewrite(source,[local,{...other,text:'🌕'.repeat(15)}]),/超过/);
});
