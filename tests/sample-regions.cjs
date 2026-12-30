const {test}=require('node:test');
const assert=require('node:assert/strict');

test('independent disk comparison counts bytes across unequal gaps and rejects a wrong middle byte',async()=>{
  const {sampleRegions}=await import('./helpers/mac-sample-regions.mjs');
  const original=['月🌙','b','C\r\n'],expected=['A','北|南','C\r\n'];
  const bands=sampleRegions(original,[20,61]);
  const patches=[
    {offset:0,next:7,original:'月🌙',text:'A'},
    {offset:27,next:28,original:'b',text:'北|南'}
  ];
  bands.check(original,expected,{patches,dirty:true});
  bands.check(expected,expected,{patches:[],dirty:false});
  const send=async msg=>{
    assert.deepEqual(msg,{op:'checkBands',parts:expected,gaps:[20,61]});
    return {length:92,firstDifference:null};
  };
  await bands.disk(send,expected);
  await assert.rejects(bands.disk(async()=>({length:92,firstDifference:22}),expected));
  await assert.rejects(bands.disk(async()=>({length:91,firstDifference:null}),expected));
  assert.equal(bands.comparisons,1);
});

test('wrong offsets, reordered patches or changes in unread bytes cannot pass the region comparison',async()=>{
  const {sampleRegions}=await import('./helpers/mac-sample-regions.mjs');
  const base=['aa','aa','aa'],expected=['aa','ab','aa'],bands=sampleRegions(base,[2,4]);
  const edit={offset:5,next:6,original:'a',text:'b'};
  const check=(patches,dirty=true)=>bands.check(base,expected,{patches,dirty});
  check([edit]);
  assert.throws(()=>check([edit],false));
  for(const wrong of [
    [],[edit,edit],[edit,{...edit,offset:0,next:1}],
    [{...edit,offset:1,next:2}],[{...edit,next:7}],
    [{...edit,original:'x'}],[{...edit,text:'x'}],
    [{offset:2,next:4,original:'aa',text:'aa'},edit],
    [edit,{offset:12,next:12,original:'',text:'x'}]
  ])assert.throws(()=>check(wrong));
});
