const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');

test('unverified Mac text gets no speculative Markdown on Return',()=>{
  const context={desktop:true,window:{__rillMac:true},document:{querySelector(){}}};
  const literal=runInNewContext(readFileSync('ui/editor.js','utf8')+'\nliteralReturn',context);
  for(const kind of ['code','metadata','context-pending'])assert.equal(literal({kind}),true);
  for(const kind of ['paragraph','list','quote','heading','math'])assert.equal(literal({kind}),false);
  context.window.__rillMac=false;
  assert.equal(literal({kind:'context-pending'}),false);
  assert.equal(literal({kind:'code'}),true);
});
