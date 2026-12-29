import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// A wrap opportunity after a backslash used to leave it on the previous
// line when selecting the first root in 风筝有多高. Test actual glyphs even
// when the caret splits a two-character marker across different text nodes.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const sweep=async(step=1)=>{
    const result=await p.evaluate(async step=>{
      await document.fonts.ready;
      const sheet=paper.querySelector('.inline-sheet');
      if(!sheet)return 'no projection';
      const pairs=Array.from(sheet.querySelectorAll('.inline-mark'))
        .filter(e=>e.textContent==='\\('||e.textContent==='\\)')
        .map(e=>{
          const chars=[],walker=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);
          for(let t;t=walker.nextNode();){
            for(let i=0;i<t.length;i++){
              const glyph=document.createRange();
              glyph.setStart(t,i);glyph.setEnd(t,i+1);chars.push(glyph);
            }
          }
          return chars;
        });
      if(pairs.length!==2)return 'expected two markers, found '+pairs.length;
      const mid=r=>{const b=r.getBoundingClientRect();return (b.top+b.bottom)/2};
      for(let w=175;w<650;w+=step){
        sheet.style.width=w+'px';
        for(const [a,b] of pairs){
          if(Math.abs(mid(a)-mid(b))>4)return {split:a.toString()+b.toString(),w};
        }
        if(sheet.scrollWidth>sheet.clientWidth+1)return {overflow:w};
      }
      sheet.style.removeProperty('width');
      return null;
    },step);
    assert.equal(result,null,JSON.stringify(result));
  };
  for(const [prefix,body] of [['','h=\\sqrt{25^2-15^2}=20'],['> ','x+'.repeat(65)+'1']]){
    const before=prefix+'从握线的手向前画一条水平线。风筝比手高 \\(',after='\\) 米。';
    const text=before+body+after;
    await p.evaluate(text=>loadFile({name:'换行.md',text}),text);
    await q('#paper math').first().click();
    assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),body);
    await sweep();
    await k.press('ArrowRight');await sweep(5);
    await k.insertText('+3');
    assert.equal(await p.evaluate(()=>serialized()),before+body+'+3'+after);
    await k.press('Meta+z');
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
    for(const pos of [before.length-1,before.length+body.length+1]){
      await p.evaluate(pos=>draw(pos,pos),pos);
      await sweep(4);
      assert.equal(await f.evaluate(el=>el.selectionStart),pos);
    }
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }
},{width:780,height:740});
console.log('Mac TeX delimiter pairs stay on one line through selection, caret movement, wrapping and undo');
