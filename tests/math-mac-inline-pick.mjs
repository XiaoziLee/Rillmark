import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const expr='x+\\sqrt{a}+\\frac{b}{c}';
  const verify=async(start,expected)=>{
    assert.deepEqual(await f.evaluate(el=>[active.start+el.selectionStart,
      el.value.slice(el.selectionStart,el.selectionEnd),el===document.activeElement,serialized(),dirty]),
      [start,expr,true,expected,false]);
    assert.equal(await q('.inline-sheet .mac-text-selection').textContent(),expr);
    assert.equal(await q('.inline-preview msqrt').count(),1);
  };
  for(const [a,b] of [['\\(','\\)'],['$','$']]){
    for(const prefix of ['','### ','> ','- [ ] ']){
      const left='记录\n\n'+prefix+'🌔 **弦长** '+a+expr+b+' 和 '+a;
      const right=b+'，保持不动。\n\n第二行。';
      const text=left+expr+right;
      for(const at of [null,3+prefix.length+2]){
        await p.evaluate(({text,at})=>{loadFile({name:'弦长.md',text});if(at!==null)draw(at)},{text,at});
        await q('#paper mfrac').nth(1).locator('mi').last().click();
        await verify(left.length,text);
        await k.insertText('t^2');
        assert.equal(await p.evaluate(()=>serialized()),left+'t^2'+right);
        await k.press('Meta+z');await verify(left.length,text);
        await k.press('ArrowRight');await k.type('+1');
        assert.equal(await p.evaluate(()=>serialized()),left+expr+'+1'+right);
        await k.press('Meta+z');
        await k.press('Escape');
        await q('#paper msqrt').nth(1).click();
        await k.press('ArrowLeft');await k.type('2');
        assert.equal(await p.evaluate(()=>serialized()),left+'2'+expr+right);
      }
    }
  }
  const text='再读 \\('+expr+'\\)。\n\n'+'中文段落\n\n'.repeat(3200);
  await p.evaluate(text=>loadFile({name:'多段.md',text}),text);
  assert.equal(await p.evaluate(()=>state.dense),true);
  await q('#paper mfrac').first().click();await verify(5,text);
  await k.insertText('y');assert.equal(await p.evaluate(()=>serialized()),text.replace(expr,'y'));
  await k.press('Meta+z');await verify(5,text);
},{width:830,height:560});
console.log('Direct Mac clicks select only the intended TeX body, including repeated formulas, a nested denominator, replacement and undo');
