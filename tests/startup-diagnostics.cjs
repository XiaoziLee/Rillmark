// Run the exact diagnostic wrapper on synthetic replies. Ordinary launches
// dispatch the original statement directly and produce no diagnostics.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runInNewContext}=require('node:vm');
const {readFileSync}=require('node:fs');
const source=readFileSync('native/src/desktop/diagnostics.rs','utf8');
const tail=source.match(/let tail = r#"([\s\S]+?)"#;/)[1];
const script='(()=>{try{window.rillNative({text:"样本文本"});'+tail;
test('startup visibility after the opening call',()=>{
  for (const hidden of [true,false]){
    const loaded=[];
    const status=runInNewContext(script,{document:{hidden},window:{rillNative(info){loaded.push(info.text)}}});
    assert.deepEqual(loaded,['样本文本']);
    assert.equal(status,hidden?'hidden':'visible');
  }
});
test('diagnostics return only allowlisted types and local code coordinates',()=>{
  for(const [error,expected] of [
    [{name:'TypeError',stack:'init@rillmark://localhost/index.html:900:21\n地点'},'fault-TypeError-900-21'],
    [{name:'RangeError',stack:'at load (http://rillmark.localhost/index.html:20:29)'},'fault-RangeError-20-29'],
    [{name:'正文',stack:'at file:///tmp/用户/index.html:123:456'},'fault-Unknown-0-0'],
    [new ReferenceError('正文与目录'),'fault-ReferenceError-0-0'],
    [null,'fault-Unknown-0-0']
  ]){
    const status=runInNewContext(script,{window:{rillNative(){throw error}}});
    assert.equal(status,expected);
  }
});
