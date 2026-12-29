import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=async(text,auto)=>{
    await p.evaluate(({text,auto})=>{
      pairSettings.bracket=auto;
      loadFile({name:'练习.md',text});
    },{text,auto});
    await q('#paper math').first().click();await k.press('ArrowRight');
  };
  const verify=async(text,hasIssue,at)=>{
    assert.deepEqual(await p.evaluate(()=>{
      const view=paper.querySelector('.inline-sheet'),target=active?.field;
      return [view?.querySelector('strong')?.textContent,view?.querySelector('a')?.textContent,
        view?.querySelectorAll('math').length,view?.querySelector('math')?.textContent,
        !!paper.querySelector('.inline-preview .tex-issue'),target===document.activeElement,
        target?.selectionStart,serialized()];
    }),['夜空','示意',1,'y',hasIssue,true,at,text]);
  };
  for(const [a,b] of [['\\(','\\)'],['$','$']]){
    const left='🌙 **夜空** '+a+'x',right=b+'。参考 '+a+'y'+b+' 和 [示意](./x.png)。';
    for(const auto of [true,false]){
      await open(left+right,auto);
      await k.type('+\\frac{');
      const close=auto?'}':'';
      await verify(left+'+\\frac{'+close+right,true,left.length+7);
      await k.type('\\sq');
      await q('.math-completions [aria-selected=true]').waitFor();
      await k.press('Tab');
      assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'x');
      await k.type('a');await k.press('Tab');
      await k.type('}{b}');
      const done=left+'+\\frac{\\sqrt{a}}{b}';
      await verify(done+right,false,done.length);
      assert.equal(await q('.inline-preview mfrac msqrt').count(),1);
      await k.press('Backspace');
      await verify(done.slice(0,-1)+right,true,done.length-1);
      await k.press('Meta+z');
      await verify(done+right,false,done.length);
      await k.press('Escape');
      assert.equal(await q('#paper math').count(),2);
      assert.equal(await p.evaluate(()=>serialized()),done+right);
    }
  }
  // Clicking the other formula must keep the broken TeX source visible.
  const text='**清晨** \\(x+\\badcmd\\)，另有 \\(z\\)。';
  await p.evaluate(text=>{loadFile({name:'标记.md',text});draw(2)},text);
  await q('.inline-sheet math').click();await k.press('ArrowRight');
  await k.insertText('3');
  assert.equal(await p.evaluate(()=>serialized()),text.replace('z','z3'));
  assert.match(await q('.inline-sheet').textContent(),/\\badcmd/);
});
console.log('Unfinished Mac inline TeX leaves neighboring formulas, bold, links, completion and undo usable');
