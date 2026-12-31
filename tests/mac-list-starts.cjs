const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runInNewContext}=require('node:vm');
const {readFileSync}=require('node:fs');

function fixture(){
  const state={large:true},resetHooks=[];
  const flow={store:{point:offset=>({page:state.page,offset})}};
  const api=runInNewContext(readFileSync('ui/mac-list-starts.js','utf8')+'\nmacListStarts',{
    hooks:{mount:[]},resetHooks,state,flow,
    pagePlain:(s,page)=>(page?s:s.replace(/^\ufeff/,'')).replace(/\r\n?/g,'\n')
  });
  const reset=()=>resetHooks.forEach(fn=>fn());
  const number=(page,text,at=text.lastIndexOf('9. '))=>{
    Object.assign(state,{page,text});
    return api.number(at);
  };
  return {api,reset,number,set:after=>api.replay({listStarts:{after}},false)};
}
const origin=(page,offset)=>({page,offset,number:8,token:'9. ',row:2});

test('a saved origin follows the exact UTF-16 page prefix and late patches, never the first matching number',()=>{
  const {api,reset,number,set}=fixture();
  const suffix='川🌊\n\n9. Oak',prefix='9. Oak\n\n',text=prefix+suffix;
  set([origin(17,5)]);
  const live={positions:[{from:17,page:20,offset:prefix.length}],
    patches:[{page:20,text:text.replaceAll('\n','\r\n')}]};
  const restore=api.saved(live,20,'9. inappropriate');
  reset();assert.equal(number(20,text),undefined);
  restore();
  assert.equal(number(20,text),8);assert.equal(number(20,text,0),undefined);
  assert.equal(api.continued({origin:[20,4],next:10,delimiter:'.'}).next,9);
  reset();assert.equal(number(20,text),undefined);
});

test('a second save splits a large late patch at normalized page boundaries without stealing an earlier list',()=>{
  const {api,reset,number,set}=fixture();
  const first='9. Oak\n\n🌊',last='彼岸\n\n9. Oak';
  const live={positions:[{from:6,page:6,offset:0}],patches:[]};
  set([origin(6,first.length+4)]);
  const restore=api.saved(live,6,first.replaceAll('\n','\r\n'));
  reset();restore();
  assert.equal(number(6,first),undefined);
  restore([{page:6,plain:first},{page:7,plain:''},{page:8,plain:last}]);
  assert.equal(number(6,first),undefined);
  assert.equal(number(8,last),8);
  assert.equal(api.continued({origin:[8,2],next:10,delimiter:'.'}).next,9);
});

test('stable pages keep a remote start, missing anchors and mid-line matches lose it',()=>{
  const {api,reset,number,set}=fixture(),text='A\n\n9. Oak';
  for(const [stablePages,positions,raw,expected] of [
    [true,[],'Other page',8],[false,[],text,undefined],
    [false,[{from:4,page:4,offset:0}],'ABC9. Oak',undefined],
    [false,[{from:4,page:4,offset:0}],'A\n\n1. Oak',undefined]
  ]){
    set([origin(4,3)]);
    const restore=api.saved({positions,patches:[],stablePages},stablePages?6:4,raw);
    reset();restore();
    assert.equal(number(4,text),expected);
  }
});

test('projected history requires the whole interval from the caret to the marker on both sides',()=>{
  const {api,number,set}=fixture();
  const span=(page,offset)=>({start:{page,offset}});
  const old={changes:[{page:2,before:'A\n\n9. Oak',after:'🌿A\n\n9. Oak'}],
    selection:{before:span(2,0),after:span(2,2)},
    listStarts:{before:[origin(2,3)],after:[origin(2,5)]}};
  const before='P\n\nA\n\n9. Oak',after='P\n\n🌿A\n\n9. Oak';
  for(const same of [true,false]){
    const entry={changes:[{page:3,before:same?before:before.replace('A','B'),after}],
      selection:{before:span(3,3),after:span(3,5)}};
    set([origin(10,0)]);
    api.project(old,entry);
    api.replay(entry,true);
    assert.equal(number(3,before),same?8:undefined);
    assert.equal(number(10,'9. Far'),8);
    api.replay(entry,false);
    assert.equal(number(3,after),8);
    assert.equal(number(10,'9. Far'),8);
  }
});
