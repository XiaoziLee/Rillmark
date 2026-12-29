const {test}=require('node:test');
const {runInNewContext}=require('node:vm');
const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');
const source=readFileSync('ui/source-lines.js','utf8');
const {starts,lowerBound}=runInNewContext(source+'\nsourceLines',{hooks:{status:[],start:[]}});
test('physical line offsets match UTF-16 caret units after normalization',()=>{
  for(const text of ['', '\n', '甲\n\n🌏\n', 'e\u0301\t👩🏽‍💻\n右', '软\u2028换行\n仍在下一行']){
    const rows=starts(text);
    const expected=[0];
    for(const match of text.matchAll(/\n/g))expected.push(match.index+1);
    assert.deepEqual(Array.from(rows),expected);
    for(let cursor=0;cursor<=text.length;cursor++){
      const line=lowerBound(rows.length,i=>rows[i]<=cursor);
      assert.equal(line,text.slice(0,cursor).split('\n').length);
    }
  }
});
test('visible label search does not visit every line',()=>{
  const rows=starts('🌏\n'.repeat(180000));
  assert.equal(rows.length,180001);
  assert.equal(rows[180000],540000);
  for(const first of [0,1,98,67000,179999,180000,180001]){
    let probes=0;
    assert.equal(lowerBound(rows.length,i=>{probes++;return rows[i]<first*3}),first);
    assert.ok(probes<=18);
  }
});

// Simulate late and failed lookups. Never display the outgoing document's
// line number on the replacement window or retry in a tight loop.
test('a delayed line lookup never attaches to another owner',async()=>{
  const hooks={start:[]},pageChanged=[],pageReset=[],reads=[],jobs=[],paint=[];
  const state={large:true,raw:true,text:'文稿\n'};
  const flow={
    store:{pieces:[{page:3}]},
    cachedContext:()=>null,
    readContext:page=>new Promise((resolve,reject)=>reads.push({page,resolve,reject}))
  };
  const helpers={starts,lowerBound,measure(){},label(){}};
  const code=readFileSync('ui/stream-line-numbers.js','utf8');
  const lines=runInNewContext(code+'\nstreamLineNumbers',{state,flow,hooks,pageChanged,pageReset,blocks:[],
    setTimeout:fn=>jobs.push(fn),clearTimeout(){},pageBusy:false,switching:false,composing:false});
  hooks.start.forEach(fn=>fn());
  const paintRows=()=>lines.render(null,null,()=>paint.push('refresh'),helpers);
  paintRows();paintRows();
  assert.equal(jobs.length,1);
  const first=jobs.shift()();
  assert.equal(reads[0].page,3);
  flow.store={pieces:[{page:9}]};
  pageReset.forEach(fn=>fn());
  paintRows();
  reads.shift().resolve({line:19,page:3});await first;
  assert.deepEqual(paint,[]);
  const error=jobs.shift()();
  reads.shift().reject(Error('missing'));await error;
  assert.deepEqual(paint,[]);assert.equal(jobs.length,0);
  paintRows();
  const retry=jobs.shift()();
  reads.shift().resolve({line:81,page:9});await retry;
  assert.deepEqual(paint,['refresh']);
  paintRows();assert.equal(jobs.length,0);
  pageChanged.forEach(fn=>fn({changes:[{page:1}]}));
  paintRows();assert.equal(jobs.length,1);
});
