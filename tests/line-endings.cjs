const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runInNewContext}=require('node:vm');
const {readFileSync}=require('node:fs');

const script=readFileSync('ui/line-endings.js','utf8')+'\nlineEndings';
test('renumbering a list inserts multiple new breaks before the original sequence',()=>{
  for(const ending of ['\r\n','\n','\r']){
    const state={text:'1. A\n2. B\n3. C\n4. D'};
    const original='B\n\r';
    const fileInfo={ending,endings:original};
    const api=runInNewContext(script,{state,fileInfo});
    const edit=api.insert(9,()=>api.plan(9,'\n3. C\n4','甲\n\n   乙\n3. B\n4. C\n5'));
    assert.equal(api.insertAt,undefined);
    assert.equal(edit.at,1);
    api.apply(edit);
    assert.equal(fileInfo.endings,'B'+(ending==='\r\n'?'B':ending).repeat(3)+'\n\r');
    api.apply(edit,true);assert.equal(fileInfo.endings,original);
    api.apply(edit);assert.equal(fileInfo.endings.length,6);
  }
});
test('nested or failed commands restore the previous insertion hint',()=>{
  const api=runInNewContext(script,{});
  api.insert(7,()=>{
    assert.throws(()=>api.insert(12,()=>{throw Error('stop')}),/stop/);
    assert.equal(api.insertAt,7);
  });
  assert.equal(api.insertAt,undefined);
});
