import {test} from './browser.mjs';
import assert from 'node:assert/strict';

// While the focused field stays mounted, scrolling can detach several runs
// between it and the next visible field. No key may edit that entire gap.
await test(async(p,k)=>{
  const frame=()=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const move=async(backwards)=>{
    await frame();
    await p.evaluate(backwards=>{scrollPane.scrollTop=backwards?0:12000},backwards);
    await p.waitForFunction(backwards=>{
      if(!active?.field||active.field!==document.activeElement)return false;
      const i=blocks.indexOf(active.block);
      return backwards?blocks[i-1]?.end<active.start:blocks[i+1]?.start>active.end;
    },backwards);
  };
  for(const backwards of [false,true])for(const token of ['x','👩🏽‍💻','e\u0301','\r\n']){
    const at=backwards?24576:4096;
    const start=backwards?at-(token==='\r\n'?1:token.length):at;
    const before='x'.repeat(start),after='a'.repeat(33600)+'\r\nB\n';
    await p.evaluate(async({at,before,after,token,backwards})=>{
      await webOpen(new File([before,token,after,'y'.repeat(2500000)],'离屏.md'));
      if(!state.raw)toggleSource();
      draw(at,at,{left:!backwards});
    },{at,before,after,token,backwards});
    assert.equal(await p.evaluate(back=>back?active.start:active.end,backwards),at,token);
    await move(backwards);
    await k.press(backwards?'Backspace':'Delete');
    assert.ok(await p.evaluate(prefix=>pageEdits.size===1&&pageEdits.get(0)?.text.startsWith(prefix),before+after),token);
    await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&!pageEdits.size&&!!active?.field);
    assert.ok(await p.evaluate(({prefix,at})=>flow.store.pieces[0].raw.startsWith(prefix)&&
      active.start+active.field.selectionStart===at,{prefix:before+token+after,at}));
  }
  // A smaller file with thousands of paragraphs also uses virtual runs,
  // but keeps its whole text and the ordinary undo stack in memory.
  for(const backwards of [false,true]){
    const token='👩‍👩‍👧‍👦',at=backwards?24576:4096;
    const before='x'.repeat(at-(backwards?token.length:0)),after='a'.repeat(45000)+'\n\n尾段'.repeat(3000);
    await p.evaluate(({text,at,backwards})=>{
      loadFile({name:'密集.md',text});
      draw(at,at,{left:!backwards});
    },{text:before+token+after,at,backwards});
    assert.ok(await p.evaluate(()=>state.dense&&!state.large&&!state.raw));
    await move(backwards);
    await k.press(backwards?'Backspace':'Delete');
    assert.ok(await p.evaluate(text=>state.text===text,before+after));
    await k.press('Control+z');
    assert.ok(await p.evaluate(text=>!dirty&&state.text===text,before+token+after));
  }
});
