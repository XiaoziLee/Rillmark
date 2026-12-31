const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');

function setup(){
  const calls=[],cache={};
  const {batchMathSource,rebaseMathRows}=runInNewContext(
    readFileSync('ui/math.js','utf8')+'\n'+readFileSync('ui/math-inline.js','utf8')+
    '\nmathWindow=cache;({batchMathSource,rebaseMathRows})',{
      mathPreferences:{defaults:()=>({inline:true,tags:'all'})},
      state:{},hooks:{start:[],update:[],key:[]},document:{addEventListener(){}},
      syntaxFeatures:{},cache,earlierMacMath:()=>cache.waiting,
      call:request=>{calls.push(request);return [[8,9]]}
    });
  const run={},input={subset:[{},run,{}],runs:['$z$','Row $x$','$y$'],before:[],after:[]};
  const source=(changes={},base=0)=>batchMathSource({...input,...changes},run,base);
  const prior={rows:[{start:5,end:6,html:'<math/>'}],source:source()};
  return {cache,calls,run,source,shift:(next,size=10)=>rebaseMathRows(prior,next,size)};
}

test('only the edited run is reparsed, with the real UTF-16 block base and exact peer order',()=>{
  const {calls,run,source,shift}=setup();
  for(const change of [
    {runs:['$z$','Row $x$','$w$']},
    {runs:['$y$','Row $x$','$z$']},
    {runs:['$z$','Row $x$']},
    {subset:[run,{},{}],runs:['Row $x$','$z$','$y$']},
    {subset:[{},{}]}
  ])assert.equal(shift(source(change)),undefined);
  assert.equal(calls.length,0);
  const changed=source({runs:['$z$','🌊 Row $x$','$y$']},3);
  const row=shift(changed)[0];
  assert.deepEqual([row.start,row.end,row.html],[5,6,'<math/>']);
  const [req]=calls;
  assert.equal(req.op,'rebaseInline');
  assert.equal(req.syntax.fragment,true);
  assert.equal(req.value,'Row $x$');
  assert.equal(req.text,'🌊 Row $x$');
  assert.equal(shift(changed,5),undefined);
});

test('resolved or pending context and changed commands require full TeX layout',()=>{
  const {cache,source}=setup();
  for(const field of ['before','after','references'])
    assert.equal(source({[field]:[['x',false]]}),undefined);
  for(const prefix of ['\\newcommand','\\def','\\ref','\\eqref','\\DeclareMathOperator'])
    assert.equal(source({runs:[prefix,'Row $x$','$y$']}),undefined);
  cache.waiting=true;assert.equal(source(),undefined);
  cache.waiting=false;cache.local={needed:8};assert.equal(source(),undefined);
  cache.local.needed=0;cache.missing=true;assert.equal(source(),undefined);
});
