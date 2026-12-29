import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const code=['pages','files'].map(name=>
  readFileSync(new URL('../ui/'+name+'.js',import.meta.url),'utf8')).join('\n');
let dialogs=0,draws=0;
const notices=[];
const context={
  window:{},document:{addEventListener(){},createElement(){dialogs++;throw Error('unexpected dialog')}},
  state:{},dirty:false,composing:false,streamInput:{pending:false},webCopy:{busy:false},hooks:{start:[],status:[],key:[]},
  newDocumentEnding:{value:()=>'\n'},lineEndings:{read:()=>undefined},
  TextDecoder,scrollPane:{},status(){},draw(){draws++},notify:message=>notices.push(message)
};
const {webOpen,file,LIMIT}=runInNewContext(code+'\n;({webOpen,file:()=>browserFile,LIMIT})',context);
const source=(name,...parts)=>Object.assign(new Blob(parts),{name});
const initial=source('保留文稿.md','\ufeff保留\r\n');
await webOpen(initial);
assert.equal(context.state.text,'保留\n');
assert.equal(file(),initial);
// The read started while idle, but pending selection input now owns
// the document even though its eventual change has not set dirty yet.
let finish;
const reading=webOpen({name:'别替换.md',size:5,arrayBuffer:()=>new Promise(done=>{finish=done})});
context.streamInput.pending=true;
finish(new ArrayBuffer(5));
await reading;
assert.match(notices.pop(),/先结束输入/);
assert.equal(dialogs,0);
assert.equal(file(),initial);
assert.equal(context.state.text,'保留\n');
context.streamInput.pending=false;
context.dirty=true;
for(const [size,bytes] of [[5,4],[10,0],[LIMIT,LIMIT-1],[1,2]]){
  await webOpen({name:'丢字.md',size,arrayBuffer:async()=>new ArrayBuffer(bytes)});
  assert.equal(dialogs,0,'an incomplete read must not ask to discard edits');
  assert.match(notices.pop(),/不完整/);
  assert.equal(file(),initial);
  assert.equal(context.state.text,'保留\n');
}
assert.equal(draws,1);
context.dirty=false;
let release;
const pending=webOpen({name:'迟到.md',size:20,
  arrayBuffer:()=>new Promise(resolve=>{release=resolve})});
const retry=source('重试.md','文'.repeat(2),'a'.repeat(LIMIT-6));
await webOpen(retry);
release(new ArrayBuffer(7));
await pending;
assert.equal(file(),retry);
assert.equal(context.state.large,false);
assert.equal(context.state.text.length,LIMIT-4);
assert.deepEqual(notices,[],'a stale read cannot replace a newer open or show an unrelated warning');
const empty=source('空白.md','');
await webOpen(empty);
assert.equal(file(),empty);
assert.equal(context.state.text,'');
assert.equal(draws,3);
console.log('Web open validates actual ordinary-file bytes before discard, including the 2 MiB edge and late reads');
