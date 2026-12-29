import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,_f,q)=>{
  p.setDefaultTimeout(15000);
  const ready=()=>p.waitForFunction(()=>!!streamSelection.current?.data&&!streamSelection.current.formatting&&!flow.reading);
  const check=async(on,raw)=>{
    await ready();
    const result=await p.evaluate(async on=>{
      const item=streamSelection.current;
      return {dirty,exact:await exact(on),selected:item.data.text===selected(on),
        direction:item.span.direction,sink:document.activeElement.id,changes:pageEdits.size};
    },on);
    assert.deepEqual(result,{dirty:on,exact:true,selected:true,direction:raw?'forward':'backward',
      sink:'stream-selection',changes:on?2:0});
  };
  for(const raw of [false,true]){
    if(raw){await p.reload();await q('body[data-ready]').waitFor()}
    await p.evaluate(async raw=>{
      const prefix='\ufeff开头\r\n\r\n左😀',middle='中段'+'a'.repeat(3*65536)+'终点';
      const tail='尾\r\n\r\n'+'尾'.repeat(740000);
      const body=on=>{
        const m=on?'**':'';
        return '选甲'+m+'\r\n\r\n'+m+middle+m+'\r\r'+m+'末';
      };
      window.selected=on=>body(on).replace(/\r\n?/g,'\n');
      const source=on=>prefix+(on?'**':'')+body(on)+(on?'**':'')+tail;
      await webOpen(new File([source(false)],'跨页粗体.md'));
      state.raw=raw;
      await flow.jump({page:0,offset:1});
      const records=await flow.store.fetch(0,4);
      const a={page:0,offset:pagePlain(records[0].text,0).indexOf('选甲')};
      const b={page:3,offset:pagePlain(records[3].text,3).indexOf('末尾')+1};
      window.exact=async(on,blob=patchedWebDocument(browserFile,sortedPatches()))=>
        new TextDecoder('utf-8',{ignoreBOM:true}).decode(await blob.arrayBuffer())===source(on);
      window.downloads=[];
      downloadMarkdown=blob=>downloads.push(blob);
      streamSelection.select(raw?a:b,raw?b:a);
    },raw);
    await check(false,raw);
    await k.press('Control+b');await check(true,raw);
    await k.press('Control+s');
    assert.ok(await p.evaluate(()=>downloads.length===1&&exact(true,downloads[0])));
    await k.press('Control+z');await check(false,raw);
    await k.press('Control+y');await check(true,raw);
    await q('#tools button[title^="粗体"]').click();await check(false,raw);
    await p.evaluate(()=>executeEditorCommand('bold'));await check(true,raw);
    await p.evaluate(()=>document.activeElement.dispatchEvent(
      new InputEvent('beforeinput',{inputType:'formatBold',bubbles:true,cancelable:true})));
    await check(false,raw);
    await k.press('Control+z');await check(true,raw);
  }
});
console.log('Remote bold preserves exact bytes, selection direction, undo and redo across long paragraphs');
