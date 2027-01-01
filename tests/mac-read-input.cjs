const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');

function session(){
  const events={},recovered=[],saves=[];
  const origin={isConnected:true,focus(){context.document.activeElement=this}};
  const field={...origin,value:'',style:{},remove(){context.document.activeElement=null},
    setAttribute(){},addEventListener(name,fn){events[name]=fn}};
  const context={
    desktop:true,window:{__rillMac:true},composing:false,pageBusy:false,switching:false,
    document:{activeElement:origin,createElement:()=>field,body:{append(){}}},
    state:{text:'River',large:true},streamSelection:{},flow:{store:{}},
    scrollPane:{getBoundingClientRect:()=>({left:0,top:0})},
    setTimeout,notify(){},streamInput:{recover:(_,text)=>recovered.push(text)},saveFile:as=>saves.push(as)
  };
  const input=runInNewContext(readFileSync('ui/mac-read-input.js','utf8')+'\nmacReadInput',context);
  const key=key=>events.keydown({key,preventDefault(){},stopPropagation(){}});
  return {field,context,origin,events,key,recovered,saves,input,job:input.start()};
}

test('A disk jump cannot commit a late read to an older field or a replacement document',()=>{
  for(const change of [s=>s.origin.focus(),s=>s.context.flow.store={},s=>s.context.state.raw=true,
    s=>s.context.state.text+='!',s=>s.context.state.readOnly=true,s=>s.context.switching=true]){
    const s=session();
    s.field.value='🌙';s.key('Enter');s.key('Tab');s.field.value='后';s.job.save=false;
    change(s);
    assert.equal(s.job.claim(),false);
    s.job.finish(false);
    assert.deepEqual(s.recovered,['🌙\n\t后']);
    assert.deepEqual(s.saves,[]);
    assert.equal(s.input.current,null);
  }
});

test('Neither a failed read nor a menu undo may discard marked text before IME confirmation',async()=>{
  const {field,events,input,job,recovered}=session();
  field.value='初';
  events.compositionstart();job.cancel();
  assert.equal(input.current,job);
  assert.equal(job.claim(),false);
  const ready=job.wait();
  events.compositionend({data:'春'});
  await ready;
  job.finish(false);
  assert.deepEqual(recovered,['初春']);
});

test('Cancelling a jump detaches its save and late result without cancelling the next jump',()=>{
  const {field,input,job,saves,recovered}=session();
  field.value='cancel';job.save=true;
  job.cancel();
  const next=input.start();
  assert.equal(job.claim(),false);
  job.finish(false);
  assert.equal(input.current,next);
  assert.deepEqual(saves,[]);
  assert.deepEqual(recovered,[]);
});

test('Page stepping includes a trailing line terminator but never invents a neighbouring page',()=>{
  const step=runInNewContext(readFileSync('ui/flow-keys.js','utf8')+'\nmacReadStep');
  for(const key of ['arrowdown','arrowright']){
    assert.equal(step(key,3,'end\n',0,1,3).page,2);
    assert.equal(step(key,3,'end',0,1,3).page,2);
    assert.equal(step(key,3,'end!',0,1,3),undefined);
    assert.equal(step(key,3,'end\n\n',0,1,3),undefined);
    assert.equal(step(key,3,'end\n',0,1,2),undefined);
  }
  for(const key of ['arrowup','arrowleft']){
    assert.equal(step(key,0,'start',2,4,10).page,1);
    assert.equal(step(key,0,'start',0,2,10),undefined);
    assert.equal(step(key,1,'start',2,4,10),undefined);
  }
  assert.equal(step('delete',3,'end\n',0,1,3),undefined);
  assert.equal(step('backspace',0,'start',2,4,10),undefined);
});
