import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

const original='\ufeff甲\r\n乙\n丙\r丁\r\n戊\n';
const inserted=original.replace('乙','乙多\r\n新');
const check=(p,text,dirty)=>p.evaluate(()=>[serialized(),dirty]).then(value=>assert.deepEqual(value,[text,dirty]));

await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'混合.md',text}),original);
  await q('#source').click();
  await f.evaluate(el=>el.setSelectionRange(3,3));
  await k.insertText('多\n新');
  await check(p,inserted,true);
  await f.evaluate(el=>{
    const i=el.value.indexOf('丙');
    el.setSelectionRange(i,i+2);
  });
  await k.press('Backspace');
  const removed=inserted.replace('丙\r','');
  await check(p,removed,true);
  const saved=p.waitForEvent('download');await q('#save').click();
  assert.ok((await readFile(await (await saved).path())).equals(Buffer.from(removed)));
  await k.press('Control+z');await check(p,inserted,true);
  await k.press('Control+z');await check(p,original,false);
  await k.press('Control+y');await check(p,inserted,true);
  await k.press('Control+y');await check(p,removed,true);
  await q('#source').click();await check(p,removed,true);
});

await test(async(p,k,f,q)=>{
  const raw='首\r\n分\n尾\r';
  await p.evaluate(text=>loadFile({name:'重复.md',text}),raw);
  await q('#source').click();
  // Consecutive identical characters admit more than one string diff.
  // Insert two breaks before the existing LF and coalesce their history.
  await f.evaluate(el=>{
    el.setSelectionRange(3,3);
    for(let i=0;i<2;i++){
      el.setRangeText('\n',el.selectionStart,el.selectionEnd,'end');
      el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:'\n'}));
    }
  });
  const added='首\r\n分\r\n\r\n\n尾\r';
  await check(p,added,true);
  await k.press('Control+z');await check(p,raw,false);
  await k.press('Control+y');await check(p,added,true);
  await f.evaluate(el=>el.setSelectionRange(3,4));
  await k.press('Backspace');await check(p,'首\r\n分\r\n\n尾\r',true);
  await k.press('Control+z');await check(p,added,true);
});

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.sent=[];
    window.ipc={postMessage:raw=>sent.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(text=>rillNative({type:'opened',documentId:42,name:'交错.md',text}),original);
  const last=op=>p.evaluate(op=>sent.filter(m=>m.op===op).at(-1)?.text,op);
  const saved=()=>p.evaluate(()=>rillNative({type:'saved',name:'交错.md'}));
  await q('#save').click();
  assert.equal(await last('save'),original);
  // Same normalized text, different bytes. A delayed save must not mark
  // the newer edit clean or suppress its recovery snapshot.
  await p.evaluate(()=>{
    replaceRange(3,4,'');
    replaceRange(3,3,'\n');
    draw();
  });
  const changed=original.replace('乙\n','乙\r\n');
  await check(p,changed,true);
  await saved();await check(p,changed,true);
  await p.evaluate(()=>flushDraft());
  assert.equal(await last('draft'),changed);
  await q('#save').click();
  assert.equal(await last('save'),changed);
  await saved();await check(p,changed,false);
  await k.press('Control+z');await k.press('Control+z');
  await check(p,original,true);
  await k.press('Control+y');await k.press('Control+y');
  await check(p,changed,false);
  await p.evaluate(()=>loadFile({name:'下一篇.md',text:'换稿\n正文'}));
  await check(p,'换稿\n正文',false);
});

await test(async(p,k,f,q)=>{
  const raw='\ufeff'+Array.from({length:3200},(_,i)=>'段落'+i+(i%2?'\r\n\r\n':'\n\n')).join('');
  await p.evaluate(async text=>{
    loadFile({name:'长稿.md',text});
    await flow.jump({page:0,offset:state.text.indexOf('段落1632\n')});
  },raw);
  assert.equal(await p.evaluate(()=>state.dense),true);
  await k.insertText('插入\n两行\n');
  const expected=raw.replace('段落1632','插入\n两行\n段落1632');
  assert.ok(await p.evaluate(text=>serialized()===text,expected));
  await k.press('Control+z');
  assert.ok(await p.evaluate(text=>serialized()===text&&!dirty,raw));
  await k.press('Control+y');
  assert.ok(await p.evaluate(text=>serialized()===text&&dirty,expected));
});
console.log('Ordinary and dense mixed endings survive edits, downloads, drafts, save races and history');
