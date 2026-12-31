const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');

function counts(){
  const timers=new Set(),workers=[],values=[];
  const {read}=runInNewContext(readFileSync('ui/selection-stats.js','utf8')+'\n;selectedStats',{
    setTimeout:fn=>{timers.add(fn);return fn},
    clearTimeout:fn=>timers.delete(fn),
    connect(){},editorModule:{},Blob,URL:{createObjectURL:()=> 'blob:stats'},
    Worker:class{
      constructor(){workers.push(this)}
      terminate(){this.stopped=true}
      postMessage({text}){this.size=text.length}
    },
    call:({text})=>({characters:text.length})
  });
  function select(text){read(text,data=>values.push(data.characters))}
  function run(){for(const fn of [...timers]){timers.delete(fn);fn()}}
  return {select,run,workers,values};
}

test('leaving the editor before a deferred selection count cancels that count',()=>{
  const {select,run,values,workers}=counts();
  select('old');select(null);run();
  select('x'.repeat(64001));select(null);run();
  assert.deepEqual(workers,[]);
  assert.deepEqual(values,[]);
  select('same');run();select(null);select('same');run();
  assert.deepEqual(values,[4,4]);
});

test('a worker result already on the way cannot overwrite a subsequent count',()=>{
  const {select,run,values,workers}=counts();
  select('x'.repeat(64001));run();
  const [old]=workers;
  assert.equal(old.size,64001);
  select(null);
  assert.equal(old.stopped,true);
  select('fresh');run();
  old.onmessage({data:{characters:64001}});
  run();
  assert.deepEqual(values,[5]);
});
