import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const unit='中 $\\frac{1}{2}$ 文 ';
  const text=unit.repeat(180)+'末尾';
  const position=unit.length*80;
  await p.evaluate(async text=>{
    state.inline=true;loadFile({name:'长段落.md',text});
    await document.fonts.ready;
  },text);
  const open=async at=>{
    const result=await p.evaluate(at=>{
      scrollPane.scrollTop=0;
      draw(at);
      const caret=paper.querySelector('.inline-sheet .inline-caret');
      const box=caret?.getBoundingClientRect(),pane=scrollPane.getBoundingClientRect();
      return {top:box?.top,bottom:box?.bottom,paneTop:pane.top,paneBottom:pane.bottom,
        count:paper.querySelectorAll('.inline-sheet math').length,at:active.field.selectionStart};
    },at);
    assert.equal(result.at,at);assert.ok(result.count>=179);
    assert.ok(result.top>=result.paneTop&&result.bottom<=result.paneBottom,JSON.stringify(result));
    const before=await p.evaluate(()=>scrollPane.scrollTop);
    await p.evaluate(()=>showCaret());
    assert.ok(Math.abs(await p.evaluate(()=>scrollPane.scrollTop)-before)<1);
  };
  await open(position);
  assert.deepEqual(await f.evaluate(el=>{
    const visible=!!projectedCaretBox(el);
    const at=el.selectionStart;
    el.setSelectionRange(at+1,at+1);
    const stale=projectedCaretBox(el);
    el.setSelectionRange(at,at+1);
    const selection=projectedCaretBox(el);
    el.setSelectionRange(at,at);
    return [visible,!!stale,!!selection,!!projectedCaretBox(el)];
  }),[true,false,false,true]);
  await k.insertText('补');
  assert.equal(await f.inputValue(),text.slice(0,position)+'补'+text.slice(position));
  await k.press('Control+z');assert.equal(await f.inputValue(),text);
  await open(position+unit.indexOf('1'));
  await q('.inline-preview math').waitFor();
  await open(text.length);
  await open(0);
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),[text,false]);
},{width:440,height:440});
console.log('Caret reveal follows the projected line of a long paragraph, even inside active TeX');
