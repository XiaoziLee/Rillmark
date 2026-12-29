import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';
import {source,formatted,line,selectHeading} from './support/stream-heading.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(16000);
  const open=async raw=>{
    await p.evaluate(text=>webOpen(new File([text],'页边缘.md')),source);
    await p.evaluate(selectHeading,raw);
    await p.waitForFunction(()=>!!streamSelection.current?.data);
  };
  const idle=()=>p.waitForFunction(()=>!!streamSelection.current?.data&&!streamSelection.current.formatting&&
    !flow.reading&&!pageBusy);
  async function check(text,raw,selected){
    await idle();
    const result=await p.evaluate(async({text,selected})=>{
      const bytes=await patchedWebDocument(browserFile,sortedPatches()).arrayBuffer();
      const item=streamSelection.current;
      return {same:new TextDecoder('utf-8',{ignoreBOM:true}).decode(bytes)===text,
        selected:item.data.text===selected,dir:item.span.direction,focused:document.activeElement.id==='stream-selection',
        dirty};
    },{text,selected});
    assert.deepEqual(result,{same:true,selected:true,dir:raw?'forward':'backward',focused:true,dirty:text!==source});
  }
  const save=async expected=>{
    const promise=p.waitForEvent('download');
    await k.press('Control+s');
    const file=await readFile(await (await promise).path());
    assert.equal(file.equals(Buffer.from(expected)),true,'download changed bytes outside selected markers');
  };
  for(const raw of [false,true]){
    if(raw){await p.reload();await q('body[data-ready]').waitFor()}
    await open(raw);
    const original='点\n'+line+'\n\n# 末';
    const selected=n=>'点\n'+'#'.repeat(n)+' '+line+'\n\n'+'#'.repeat(n)+' 末';
    await check(source,raw,original);
    await k.press('Control+3');
    await check(formatted(3),raw,selected(3));
    await save(formatted(3));
    await k.press('Control+z');await check(source,raw,original);
    await k.press('Control+y');await check(formatted(3),raw,selected(3));
    await q('#headings').selectOption('promote');await check(formatted(2),raw,selected(2));
    await p.evaluate(()=>executeEditorCommand('demote'));await check(formatted(3),raw,selected(3));
    await k.press('Control+0');await check(formatted(0),raw,'点\n'+line+'\n\n末');
    await save(formatted(0));
    await k.press('Control+z');await check(formatted(3),raw,selected(3));
  }

  // The range is available, but the actual heading marker lives on the
  // preceding page. Ignore a late prefix read once the user selects elsewhere.
  await p.reload();await q('body[data-ready]').waitFor();
  await open(true);
  const safe=await p.evaluate(async()=>{
    const store=flow.store,read=store.fetch;
    let signal,release;
    const seen=new Promise(resolve=>signal=resolve);
    const gate=new Promise(resolve=>release=resolve);
    store.fetch=async(first,count)=>{
      if(first===1&&count===1){signal();await gate}
      return read(first,count);
    };
    const command=applyHeading(6);
    await seen;
    streamSelection.select({page:2,offset:1},{page:2,offset:2});
    const current=streamSelection.current;
    release();await command;store.fetch=read;
    return streamSelection.current===current&&!dirty&&!pageEdits.size;
  });
  assert.ok(safe,'a delayed lookup cannot retarget a changed selection');

  // Exactly column zero at the next page excludes its first line.
  await p.reload();await q('body[data-ready]').waitFor();
  const a='\ufeff首行\r\n',b='b'.repeat(65536-Buffer.byteLength(a)-1)+'\n';
  const tail='不应修改\r\n\r\n'+'t'.repeat(2200000);
  await p.evaluate(async text=>{
    await webOpen(new File([text],'换行边界.md'));
    streamSelection.select({page:0,offset:0},{page:1,offset:0});
  },a+b+tail);
  await idle();
  await k.press('Control+2');await idle();
  await save('\ufeff## 首行\r\n## '+b+tail);
  await k.press('Control+0');await idle();
  await save(a+b+tail);
});
console.log('Cross-page headings preserve partial lines, direction, split markers, exact raw saves and undo in both modes');
