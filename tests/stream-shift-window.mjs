import {test} from './browser.mjs';
import assert from 'node:assert/strict';

// Place the cursor at the first or last *loaded* code unit. A three-page
// window ending on a Unicode scalar can still end inside its grapheme.
await test(async(p,k)=>{
  p.setDefaultTimeout(12000);
  let first=true;
  async function open(glyph,left,raw){
    if(!first){await p.reload();await p.waitForSelector('body[data-ready]')}
    first=false;
    await p.evaluate(async({glyph,left,raw})=>{
      const first=[...glyph][0],lead=new TextEncoder().encode(first).length;
      const prefix='x'.repeat(6*65536-lead),suffix='y'.repeat(2200000);
      await webOpen(new File([prefix,glyph,suffix],'加载边界.md'));
      if(raw)toggleSource();
      await flow.jump({page:left?7:4,offset:100});
      const store=flow.store,read=store.fetch;
      const gate=new Promise(resolve=>window.release=resolve);
      store.fetch=async(...args)=>{
        await gate;
        if(window.failRead)throw Error('相邻读取失败');
        return read(...args);
      };
      await flow.jump(left?{page:6,offset:0}:{page:5,offset:65536-lead+first.length});
      window.exact=async(value,shorten=0)=>{
        const bytes=await patchedWebDocument(browserFile,sortedPatches()).arrayBuffer();
        return new TextDecoder().decode(bytes)===prefix.slice(0,prefix.length-shorten)+value+suffix;
      };
    },{glyph,left,raw});
    assert.ok(await p.evaluate(left=>left?active.start===0&&active.field.selectionStart===0:
      active.end===state.text.length&&active.field.selectionEnd===active.field.value.length,left));
  }
  for(const [left,glyph,raw] of [[true,'🇦🇧🇨',false],[false,'👩🏽',true],[true,'e\u0301',true],[false,'👩‍💻',false]]){
    await open(glyph,left,raw);
    await k.press(left?'Shift+ArrowLeft':'Shift+ArrowRight');
    await k.press('Backspace');
    assert.ok(await p.evaluate(g=>!dirty&&streamInput.pending&&exact(g),glyph));
    await p.evaluate(()=>release());
    await p.waitForFunction(()=>dirty&&!streamInput.pending);
    assert.ok(await p.evaluate(g=>exact(g),glyph==='🇦🇧🇨'?'🇨':''),glyph);
    await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&!!streamSelection.current?.data);
    assert.ok(await p.evaluate(g=>exact(g),glyph));
    assert.deepEqual(await p.evaluate(()=>[streamSelection.current.span.direction,streamSelection.current.data.text]),
      [left?'backward':'forward',glyph==='🇦🇧🇨'?'🇦🇧':glyph]);
    await k.press('Control+Shift+z');
    await p.waitForFunction(()=>dirty&&!streamSelection.current);
    assert.ok(await p.evaluate(g=>exact(g),glyph==='🇦🇧🇨'?'🇨':''));
  }
  await open('👩🏽',true,true);
  await k.press('Shift+ArrowLeft');await k.press('Shift+ArrowLeft');
  await k.insertText('填入');
  await p.evaluate(()=>release());
  await p.waitForFunction(()=>dirty);
  assert.ok(await p.evaluate(()=>exact('填入',1)));
  await open('👩🏽',false,false);
  await k.press('Shift+ArrowRight');
  await p.evaluate(()=>release());
  await p.waitForFunction(()=>streamSelection.current?.data);
  assert.deepEqual(await p.evaluate(()=>[streamSelection.current.data.text,document.activeElement.id]),
    ['👩🏽','stream-selection']);
  await k.press('Delete');
  assert.ok(await p.evaluate(()=>dirty&&exact('')));
  await open('👩🏽',false,true);
  await k.press('Shift+ArrowRight');await k.press('Escape');
  await p.evaluate(()=>release());
  await p.waitForFunction(()=>!flow.reading&&!!active?.field);
  assert.ok(await p.evaluate(()=>!dirty&&!streamSelection.current&&exact('👩🏽')));
  await open('👩🏽',true,true);
  await k.press('Shift+ArrowLeft');await k.press('Delete');
  await p.evaluate(()=>{window.failRead=true;release()});
  await p.waitForFunction(()=>!!streamSelection.current?.reason&&!streamInput.pending);
  assert.ok(await p.evaluate(()=>!dirty&&exact('👩🏽')));
});
console.log('Extending a selection across an unread window resolves the whole cluster before editing');
