import {test} from './browser.mjs';
import assert from 'node:assert/strict';

for(const mode of ['rendered','raw','code'])await test(async(p,k,f,q)=>{
  const requests=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});
  await p.evaluate(async mode=>{
    const encoder=new TextEncoder();
    const first=mode==='code'?'~~~txt\n前🌱':'前🌱';
    const prefix='\ufeff'+first,rest='\r\n'+(mode==='code'?'~~~\r\n':'')+'\n结尾\r\n\r\n'+'字'.repeat(750000);
    const selected='a'.repeat(65536-encoder.encode(prefix).length)+'末尾';
    const original=prefix+selected+rest;
    await webOpen(new File([original],'富文.md'));
    window.verify=async value=>{
      const bytes=await patchedWebDocument(browserFile,sortedPatches()).arrayBuffer();
      return new TextDecoder('utf-8',{ignoreBOM:true}).decode(bytes)===(value==null?original:prefix+value+rest);
    };
    window.pasteRich=({force,md,html,plain})=>{
      streamSelection.select({page:1,offset:2},{page:0,offset:first.length});
      const el=document.activeElement;
      if(force)el.dispatchEvent(new KeyboardEvent('keydown',{key:'V',ctrlKey:true,shiftKey:true,bubbles:true}));
      const e=new ClipboardEvent('paste',{clipboardData:new DataTransfer(),bubbles:true,cancelable:true});
      for(const [type,data] of [['plain',plain],['markdown',md],['html',html]])
        if(data)e.clipboardData.setData('text/'+type,data);
      if(el.dispatchEvent(e))throw Error('paste was not intercepted');
    };
  },mode);
  if(mode==='raw')await k.press('Control+/');
  await p.evaluate(async()=>{await flow.jump({page:1,offset:2})});
  assert.equal(await p.evaluate(()=>state.raw),mode==='raw');
  const html='<p><strong>茶</strong> <a href="https://example.invalid/a b">链接</a></p>';
  const plain='茶 链接';
  const formatted='**茶** [链接](https://example.invalid/a%20b)';
  const cases=[
    [{html,plain},mode==='rendered'?formatted:plain],
    [{html,plain,force:true},plain],
    [{html,plain,md:'*Markdown*'},mode==='rendered'?'*Markdown*':plain],
    [{html:'<table><tr><td colspan="2">茶</td></tr></table>',plain},plain]
  ];
  if(mode==='rendered')cases.push(
    [{html},formatted],
    [{html:'<p><script>window.injected=true</script><img src="https://example.invalid/img" alt="图"><strong>甲</strong></p>',plain},'图**甲**']
  );
  for(const [input,expected] of cases){
    await p.evaluate(input=>pasteRich(input),input);
    assert.ok(await p.evaluate(text=>verify(text),expected),mode+' expected '+expected);
    await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&streamSelection.current?.data);
    assert.equal(await p.evaluate(()=>streamSelection.current.span.direction),'backward');
    assert.ok(await p.evaluate(()=>verify(null)));
  }
  assert.deepEqual(requests,[]);
  assert.equal(await p.evaluate(()=>window.injected),undefined);
});
console.log('Cross-page rich paste matches ordinary text, plain shortcuts, source and literal blocks with exact undo');
