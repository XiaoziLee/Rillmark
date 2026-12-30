import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const mixed='甲🌙\\|乙 **测量**（$x^2$），*测量* $x^2$ 与 \\(x^2\\) 完成';
  const value=mixed.replace('\\|','|');
  const row=i=>'| '+i+' | '+mixed+' |';
  const focus=q('#paper .grid-editor input:focus');
  for(const split of [false,true]){
    const text='\ufeff| No | Formula |\r\n| --- | --- |\r\n'+
      Array.from({length:split?620:4},(_,i)=>row(i)).join('\r\n')+'\r\n\r\n'+
      'Memo.\r\n\r\n'.repeat(split?4100:1);
    await p.evaluate(text=>{
      state.inline=true;loadFile({name:'Measurement.md',text});
      paper.style.setProperty('--document-scale','1.15');
    },text);
    const target=q('#paper tbody tr').nth(1).locator('td').nth(1);
    const expect=async (pos,end=pos)=>{
      const state=await focus.evaluate(el=>[el.value,+el.dataset.row,+el.dataset.col,el.selectionStart,el.selectionEnd]);
      assert.deepEqual(state,[value,2,1,pos,end]);
      assert.ok(await p.evaluate(text=>!dirty&&serialized()===text,text));
    };
    const point=async(tag,n)=>{
      const el=target.locator(tag);
      await el.scrollIntoViewIfNeeded();
      const [x,y]=await el.evaluate((el,n)=>{
        const range=new Range();
        range.setStart(el.firstChild,n);range.setEnd(el.firstChild,n+1);
        const b=range.getBoundingClientRect();
        return [b.left+1,b.top+b.height/2];
      },n);
      await p.mouse.click(x,y);
    };
    await point('em',1);
    const caret=value.indexOf('*测量* $')+2;
    await expect(caret);
    await k.insertText('雨');
    const edited=text.replace(row(1),()=>row(1).replace('*测量* $','*测雨量* $'));
    assert.ok(await p.evaluate(s=>dirty&&serialized()===s,edited));
    await k.press('Meta+z');await expect(caret);
    await k.press('Escape');
    for(const [i,at] of [value.indexOf('$）'),value.indexOf('$ 与'),value.indexOf('\\)')].entries()){
      await target.locator('msup').nth(i).click();
      await expect(at-3,at);
      await k.press('ArrowRight');
      await expect(at);
      if(i===1){
        await k.insertText('+1');
        const result=text.replace(row(1),()=>row(1).replace('$ 与','+1$ 与'));
        assert.ok(await p.evaluate(s=>serialized()===s,result));
        await k.press('Meta+z');await expect(at);
      }
      await k.press('Escape');
    }
    // The neighboring cell is still rendered while one input is active.
    await q('#paper tbody tr').first().locator('td').first().click();
    await point('strong',1);await expect(value.indexOf('测量')+1);
    await k.press('Escape');
  }
},{width:938,height:615});
console.log('Mac mixed table cells resolve repeated formula clicks and nearby emphasis to decoded source, including split rows');
