import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,_f,q)=>{
  p.setDefaultTimeout(15000);
  await p.evaluate(()=>localStorage.setItem('rillmark.shortcuts.v1',JSON.stringify({code:'F4'})));
  await p.reload();await q('body[data-ready]').waitFor();
  const idle=()=>p.waitForFunction(()=>!!streamSelection.current?.data&&!streamSelection.current.formatting&&!flow.reading);
  await p.evaluate(async()=>{
    const header='\ufeff开头\n\n',prefix=header+'x'.repeat(65536-new TextEncoder().encode(header).length-6)+'\r\n\r\n';
    const tail='后\n\n换行\n继续\n\n'+'z'.repeat(2200000);
    const text=m=>prefix+m+'a == b'+m+'\r\n\r\n'+m+'文件名_1'+m+tail;
    await webOpen(new File([text('')],'跨页代码.md'));
    state.raw=true;
    await flow.jump({page:0,offset:0});
    const pages=await flow.store.fetch(0,2),first=pagePlain(pages[0].text,0),last=pagePlain(pages[1].text,1);
    const start=first.lastIndexOf('a '),end=last.indexOf('后');
    if(start<0||end<0)throw Error('invalid seam');
    window.verify=async(m,blob=patchedWebDocument(browserFile,sortedPatches()))=>
      [new TextDecoder('utf-8',{ignoreBOM:true}).decode(await blob.arrayBuffer())===text(m),
        streamSelection.current.data.text==='a == b'+m+'\n\n'+m+'文件名_1',
        streamSelection.current.span.direction,dirty];
    window.multiline=()=>streamSelection.select({page:1,offset:last.indexOf('换行')},{page:1,offset:last.indexOf('继续')+2});
    downloadMarkdown=blob=>window.saved=blob;
    streamSelection.select({page:0,offset:start},{page:1,offset:end});
  });
  const check=async mark=>{
    await idle();
    assert.deepEqual(await p.evaluate(mark=>verify(mark),mark),[true,true,'forward',!!mark]);
  };
  await check('');
  await k.press('F4');await check('`');
  await k.press('Control+s');
  assert.deepEqual(await p.evaluate(()=>verify('`',saved)),[true,true,'forward',true]);
  await k.press('Control+z');await check('');
  await k.press('Control+y');await check('`');
  await q('#tools button[title^="行内代码"]').click();await check('');
  await p.evaluate(()=>executeEditorCommand('code'));await check('`');
  await k.press('Control+z');await check('');
  await p.evaluate(()=>multiline());await idle();
  await k.press('F4');await idle();
  assert.deepEqual(await p.evaluate(()=>[dirty,pageEdits.size,streamSelection.current.data.text]),
    [false,0,'换行\n继续']);
  assert.match(await q('#toast').textContent(),/语法|换行/);
});
console.log('Bound inline code preserves bytes at page seams, toggles after redo and protects line breaks');
