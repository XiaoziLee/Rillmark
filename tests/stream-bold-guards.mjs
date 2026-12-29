import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,_f,q)=>{
  p.setDefaultTimeout(15000);
  // Explicitly remap bold. Neither the old physical shortcut nor any
  // ordinary text command may edit the previous local caret.
  await p.evaluate(()=>localStorage.setItem('rillmark.shortcuts.v1',JSON.stringify({bold:'Mod+Shift+KeyB'})));
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(async()=>{
    const source='开头\n\n正常文字\n\n[链接](文稿.md)\n\n```js\n正文\n```\n\na\u0301b\n\n'+'尾'.repeat(720000);
    await webOpen(new File([source],'保留.md'));
    await flow.jump({page:0,offset:1});
    window.choose=(part,offset=0)=>{
      const at=source.indexOf(part);
      if(at<0)throw Error('fixture');
      streamSelection.select({page:0,offset:at+part.length},{page:0,offset:at+offset});
    };
    choose('正常文字');
  });
  const idle=()=>p.waitForFunction(()=>!!streamSelection.current?.data&&!streamSelection.current.formatting&&!flow.reading);
  async function untouched(){
    await idle();
    assert.deepEqual(await p.evaluate(()=>[dirty,pageEdits.size,streamSelection.current.span.direction,
      document.activeElement.id]),[false,0,'backward','stream-selection']);
  }
  await k.press('Control+b');await untouched();
  await k.press('Control+Shift+b');await idle();
  assert.equal(await p.evaluate(()=>pageEdits.get(0)?.text.startsWith('开头\n\n**正常文字**')),true);
  await k.press('Control+z');await untouched();
  for(const [part,offset] of [['正常文字\n\n[链接]',0],['正文',0],['a\u0301b',1]]){
    await p.evaluate(([part,offset])=>choose(part,offset),[part,offset]);
    await k.press('Control+Shift+b');await untouched();
    assert.match(await q('#toast').textContent(),/语法|组合字符/);
  }
  // An equivalent-looking text prefix is not authority to edit a different
  // range, even when the original store and document name still match.
  for(const mode of ['text','endpoint','edit','readonly','ime']){
    await p.evaluate(mode=>{
      choose('正常文字');
      const item=streamSelection.current;
      if(mode==='text')item.data.text='同等长度';
      if(mode==='endpoint')item.span.start.offset++;
      if(mode==='edit')item.data.records[0].before+='迟到';
      if(mode==='readonly')state.readOnly=true;
      if(mode==='ime')composing=true;
    },mode);
    await k.press('Control+Shift+b');await untouched();
    await p.evaluate(()=>{state.readOnly=false;composing=false});
  }
});
console.log('Remote bold honors binding changes and refuses clipped, protected or stale text');
