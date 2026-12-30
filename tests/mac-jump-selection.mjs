import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,a,b=a)=>p.evaluate(({text,a,b})=>{
    loadFile({name:'范围.md',text});draw(a,b);
  },{text,a,b});
  const selected=()=>f.evaluate(t=>t.value.slice(t.selectionStart,t.selectionEnd));
  const menu=command=>p.evaluate(command=>rillNative({type:'menu',command}),command);
  const source=()=>p.evaluate(()=>state.text);
  p.setDefaultTimeout(12000);
  const away=()=>p.evaluate(()=>{scrollPane.scrollTop=scrollPane.scrollHeight});
  const visible=()=>p.waitForFunction(()=>{
    if(!active?.field||document.activeElement!==active.field)return false;
    const y=caretY(active.field),pane=scrollPane.getBoundingClientRect();
    return y>pane.top&&y<pane.bottom;
  });
  const back=()=>f.evaluate(t=>t.setSelectionRange(t.selectionStart,t.selectionEnd,'backward'));
  const head='### 光与影\n\n',middle='一行文字。\n\n';
  for(const n of [140,3800]){
    const text=head+middle.repeat(n);
    await open(text,4,7);await back();await away();
    await p.waitForFunction(()=>scrollPane.scrollTop>800);
    await k.press('Meta+j');await visible();
    assert.equal(await selected(),'光与影');
    assert.equal(await f.evaluate(t=>t.selectionDirection),'backward');
    assert.equal(await source(),text);assert.equal(await p.evaluate(()=>dirty),false);
  }
  await open('一行文字。\n'.repeat(20000),0);
  await k.press('Meta+/');await f.evaluate(t=>{t.setSelectionRange(0,0);t.scrollTop=t.scrollHeight});
  assert.ok(await f.evaluate(t=>t.scrollTop>10000));
  await menu('jump-selection');assert.equal(await f.evaluate(t=>t.scrollTop),0);
  await k.press('Meta+/');
  // The heading textarea is unmounted and its former UTF-16 offset
  // now belongs to a completely different three-page window.
  await p.evaluate(async head=>{
    const file=new File([head,'一行文字。\n\n'.repeat(180000)],'滚动.md');
    window.ipc.postMessage=async raw=>{
      const {op,id,first,count,documentId}=JSON.parse(raw);
      if(!['readWindow','readIndex'].includes(op))return;
      const pages=await readWebPages(file,first,count);
      rillNative({type:'windowData',id,documentId,pages});
    };
    rillNative({type:'opened',documentId:42,...await readWebPage(file,0)});
    await flow.jump({page:0,offset:4},{page:0,offset:7});
  },head);
  await back();await away();
  const detached=()=>p.waitForFunction(()=>!active&&!flow.reading&&flow.store.pieces[0].page>3);
  await detached();await k.press('Meta+j');await visible();
  assert.equal(await selected(),'光与影');
  assert.equal(await f.evaluate(t=>t.selectionDirection),'backward');
  await k.insertText('时速');assert.ok(await p.evaluate(()=>pageEdits.get(0).text.startsWith('### 时速\n\n')));
  await k.press('Meta+z');await p.waitForFunction(()=>!dirty&&!!active?.field);
  assert.equal(await selected(),'光与影');
  await away();await detached();
  await menu('jump-selection');await visible();assert.equal(await selected(),'光与影');

  // A forward drag must still shrink from the right after jumping
  // back. An undirected range expands into the hidden heading marker.
  await f.evaluate(t=>t.setSelectionRange(t.selectionStart,t.selectionEnd,'forward'));
  await away();await detached();await k.press('Meta+j');await visible();
  assert.equal(await selected(),'光与影');
  await k.press('Shift+ArrowLeft');
  assert.equal(await selected(),'光与');
  await k.press('Backspace');
  assert.ok(await p.evaluate(()=>pageEdits.get(0).text.startsWith('### 影\n\n')));
  await k.press('Meta+z');await p.waitForFunction(()=>!dirty&&!!active?.field);
  assert.equal(await selected(),'光与');
  assert.equal(await f.evaluate(t=>t.selectionDirection),'forward');

  // Remote text keeps its original clipboard data and direction even
  // though the focus endpoint is outside the mounted bytes.
  await p.evaluate(()=>{
    streamSelection.select({page:0,offset:12},{page:0,offset:4});
    window.original=streamSelection.current;
  });
  await p.waitForFunction(()=>!!streamSelection.current?.data);
  const remote=()=>p.evaluate(()=>[streamSelection.current===original,original.data.text,original.span.direction,
    document.activeElement.id,dirty]);
  const expected=[true,'光与影\n\n一行文','backward','stream-selection',false];
  assert.deepEqual(await remote(),expected);
  await away();await detached();await menu('jump-selection');
  await p.waitForFunction(()=>!flow.reading&&flow.store.pieces[0].page===0&&scrollPane.scrollTop<500);
  assert.deepEqual(await remote(),expected);

  // A newer caret wins if a cold read completes after another click.
  await k.press('Escape');await visible();await away();await detached();
  await p.evaluate(()=>{
    const store=flow.store,read=store.fetch;
    const gate=new Promise(resolve=>window.resumeJump=resolve);
    store.fetch=async(...args)=>{
      if(args[0]===0){window.startedJump=true;await gate}
      return read(...args);
    };
  });
  await k.press('Meta+j');await p.waitForFunction(()=>window.startedJump);
  await p.evaluate(async()=>{
    const page=flow.store.pieces.at(-1).page;
    window.newPoint={page,offset:20};
    await flow.jump(newPoint);
    resumeJump();
  });
  await p.waitForFunction(()=>!flow.reading&&!!active?.field);
  assert.ok(await p.evaluate(()=>!dirty&&streamSpan.compare(flow.cursor(),newPoint)===0));
});
