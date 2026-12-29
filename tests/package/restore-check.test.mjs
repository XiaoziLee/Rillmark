import test from 'node:test';
import assert from 'node:assert/strict';
import {restoredBytes} from './restore-check.mjs';

const token='👩🏽‍💻',n=Buffer.byteLength(token);
const base='\ufeff中'+token+'a\r\nb\rc\n末尾';
const one={offset:6,next:6+n,original:token,text:''};
const two={offset:9+n,next:10+n,original:'b',text:'插入🌕'};
test('retains the exact mixed-EOL tail after deleting a full grapheme and typing elsewhere',()=>{
  assert.deepEqual(restoredBytes(base,[one,two]),Buffer.from('\ufeff中a\r\n插入🌕\rc\n末尾'));
  assert.deepEqual(restoredBytes(base,[]),Buffer.from(base));
});
test('rejects overlapping ranges, mid-codepoint offsets and stale bytes',()=>{
  for(const patches of [[one,one],[two,one],[{...one,offset:7}],[{...one,offset:5.9}],
      [{...one,next:999}],[{...two,original:'x'}]]){
    assert.throws(()=>restoredBytes(base,patches),assert.AssertionError);
  }
});
