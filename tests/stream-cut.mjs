import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const head='\ufeff甲😀\r\n',seam='末端\r\n\r正文\n\n';
  const start={page:0,offset:3},end={page:22,offset:2};
  const source=head+'a'.repeat(22*65536-Buffer.byteLength(head))+seam+'b'.repeat(20*65536);
  const suffix=seam.slice(2)+'b'.repeat(20*65536),prefix='\ufeff甲😀';
  await p.evaluate(async raw=>{
    await webOpen(new File([raw],'混合行尾.md'));
  },source);
  const select=async()=>{
    await p.evaluate(async({start,end})=>{
      await flow.jump(end);
      streamSelection.select(end,start);
    },{start,end});
    await ready();
  };
  const ready=()=>p.waitForFunction(()=>!!streamSelection.current?.data);
  const exact=async expected=>{
    assert.ok(await p.evaluate(async raw=>{
      const bytes=await patchedWebDocument(browserFile,sortedPatches()).arrayBuffer();
      return new TextDecoder('utf-8',{ignoreBOM:true}).decode(bytes)===raw;
    },expected),'exact bytes including BOM and mixed line endings');
  };
  await select();
  for(const mode of ['ignored','truncated','blocked','wrong']){
    const result=await p.evaluate(mode=>{
      const event=new ClipboardEvent('cut',{bubbles:true,cancelable:true,clipboardData:new DataTransfer()});
      const data=event.clipboardData,set=data.setData.bind(data);
      data.setData=(type,value)=>{
        if(mode==='blocked')throw Error('blocked');
        if(mode==='ignored')return;
        set(type,mode==='truncated'?value.slice(0,-1):value.slice(0,-1)+'外');
      };
      const item=streamSelection.current;
      document.activeElement.dispatchEvent(event);
      return [event.defaultPrevented,dirty,item===streamSelection.current,item.span.direction,pageEdits.size];
    },mode);
    assert.deepEqual(result,[true,false,true,'backward',0],mode);
    await exact(source);
  }
  const clip=await p.evaluate(()=>{
    const clipboardData=new DataTransfer();
    const event=new ClipboardEvent('cut',{bubbles:true,cancelable:true,clipboardData});
    document.activeElement.dispatchEvent(event);
    // Some engines give the event a distinct DataTransfer instance.
    const plain=event.clipboardData.getData('text/plain');
    if(!plain)throw Error('empty cut: '+JSON.stringify({same:event.clipboardData===clipboardData,
      prevented:event.defaultPrevented,types:[...event.clipboardData.types],dirty,focus:document.activeElement.id}));
    return plain.startsWith('\naaaa')&&plain.endsWith('aaaa末端')&&plain.length>1000000;
  });
  assert.ok(clip);
  await exact(prefix+suffix);
  assert.ok(await p.evaluate(()=>state.text.startsWith('甲😀\n\n正文')));
  await k.type('ABC');
  await exact(prefix+'ABC'+suffix);
  await k.press('Control+z');
  await exact(prefix+suffix);
  await k.press('Control+z');
  await ready();
  await exact(source);
  assert.equal(await p.evaluate(()=>streamSelection.current.span.direction),'backward');
  assert.ok(await p.evaluate(()=>state.text.length<=3*65536&&!dirty));
  await k.press('Control+Shift+z');
  await exact(prefix+suffix);
  assert.ok(await p.evaluate(()=>state.text.startsWith('甲😀\n\n正文')));
  await k.press('Control+z');
  await ready();
  await p.evaluate(()=>{
    const clipboardData=new DataTransfer();
    const event=new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData});
    event.clipboardData.setData('text/plain','新🌏\n行');
    document.activeElement.dispatchEvent(event);
  });
  await exact(prefix+'新🌏\r\n行'+suffix);
  await k.press('Control+z');
  await ready();
  const cdp=p.context().browser().browserType().name()==='chromium'?await p.context().newCDPSession(p):null;
  if(cdp)await cdp.send('Input.imeSetComposition',{text:'zhong',selectionStart:5,selectionEnd:5});
  else await p.evaluate(()=>document.activeElement.dispatchEvent(
    new CompositionEvent('compositionstart',{bubbles:true,data:'zhong'})));
  assert.ok(await p.evaluate(()=>composing));
  await exact(source);
  if(cdp)await cdp.send('Input.insertText',{text:'中文'});
  else await p.evaluate(()=>document.activeElement.dispatchEvent(
    new CompositionEvent('compositionend',{bubbles:true,data:'中文'})));
  assert.ok(await p.evaluate(()=>!composing));
  await exact(prefix+'中文'+suffix);
  await k.press('Control+z');
  await ready();
  await exact(source);
  await k.press('Backspace');
  await exact(prefix+suffix);
  await k.press('Control+z');
  await ready();
  await k.type('XYZ');
  await exact(prefix+'XYZ'+suffix);
  await k.press('Control+z');
  await k.press('Control+z');
  await ready();
  await exact(source);
  await k.press('Control+f');
  await q('#page-search input[type=search]').waitFor();
  assert.equal(await q('#stream-selection').count(),0);
  await k.press('Escape');
  await exact(source);
});
