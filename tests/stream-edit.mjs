import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async p=>{
  const transactions=await p.evaluate(()=>{
    const entries=['\ufeff标题\r\n一','😀\r二','尾\n'].map((text,page)=>
      ({page,text,offset:page*PAGE,next:page*PAGE+PAGE,size:3*PAGE}));
    const edits=new Map(),store=createStreamStore(entries[0],edits);
    const original=store.bind(entries);
    const t=store.edit(3,8,'甲\n乙');
    const edited=store.text;
    const changed=[...edits.keys()];
    restoreEdits(edits,t.changes,'before');
    const restored=store.bind(entries),clean=!edits.size;
    const at=store.edit(4,4,'分界',true);
    const emoji=store.edit(6,8,'🚀',true);
    return {original,restored,edited,clean,changed,from:t.from,at:at.changes.map(p=>p.page),emoji:emoji.from,
      persisted:edits.get(1).text};
  });
  assert.deepEqual(transactions,{original:'标题\n一😀\n二尾\n',restored:'标题\n一😀\n二尾\n',edited:'标题\n甲\n乙尾\n',
    clean:true,changed:[0,1],from:{page:0,offset:3},at:[1],emoji:{page:1,offset:2},persisted:'分界🚀\r二'});
});
console.log('one atomic cross-window replacement, raw restoration, emoji and boundary insertion OK');
