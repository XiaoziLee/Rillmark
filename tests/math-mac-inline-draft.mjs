import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const open=async text=>{
    await p.evaluate(text=>loadFile({name:'月光.md',text}),text);
    await q('#paper math').first().click();
    await k.press('ArrowRight');
  };
  const popup=q('.mac-tex-float .inline-preview');
  const problem=popup.locator('.mac-tex-unknown');
  const draft=popup.locator('.mac-tex-draft');
  const selected=()=>f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd));
  const source=()=>p.evaluate(()=>serialized());
  const nextTop=()=>q('#paper .block').last().evaluate(el=>el.getBoundingClientRect().top);
  for(const [a,b] of [['$','$'],['\\(','\\)']]){
    const left='🌙 **夜空** '+a+'x+\\frac{1}{2}',right=b+'，还有 '+a+'y'+b+'。\n\n下一段。';
    const text=left+'+\\sq'+right;
    await open(left+right);
    await p.evaluate(()=>document.fonts.ready);
    const y=await nextTop();
    await k.type('+\\sq');
    await q('.math-option[aria-selected=true]').waitFor();
    await k.press('Escape');
    await problem.waitFor();
    assert.equal(await problem.textContent(),'\\sq');
    assert.match(await draft.getAttribute('aria-label'),/第 1 行第 15 列 · 未识别的命令 \\sq/);
    assert.equal(await draft.locator('mfrac').count(),1);
    assert.equal(await draft.locator('mi').textContent(),'x');
    assert.deepEqual(await draft.evaluate(el=>{
      const color=tag=>getComputedStyle(el.querySelector(tag)).color;
      return [color('mi')===color('mn'),color('mi')!==color('mtext'),document.activeElement===active.field];
    }),[true,true,true]);
    assert.equal(await q('.inline-sheet math').textContent(),'y');
    assert.equal(await source(),text);
    assert.ok(Math.abs(await nextTop()-y)<1);
    await problem.click();
    assert.equal(await selected(),'\\sq');
    await k.insertText('\\sqrt{a}');
    assert.equal(await popup.locator('msqrt').count(),1);
    assert.equal(await popup.locator('.tex-issue').count(),0);
    assert.equal(await source(),left+'+\\sqrt{a}'+right);
    await k.press('Meta+z');assert.equal(await source(),text);
    await problem.waitFor({state:'attached'});
    await k.press('Meta+Shift+z');assert.equal(await source(),left+'+\\sqrt{a}'+right);
  }
  const valid='A $x$ here.';
  await open(valid);
  await k.insertText('+\\frac{\\misspelled}{2}');
  await popup.locator('mfrac .mac-tex-unknown').click();
  assert.equal(await selected(),'\\misspelled');
  await k.insertText('\\wrong+\\otherwrong');
  assert.equal(await draft.count(),0);
  assert.match(await popup.locator('.tex-issue').textContent(),/未识别的命令/);
  await open(valid);
  await k.insertText('+\\misspelled');
  await problem.waitFor();
  await k.press('Meta+Shift+e');await q('#export-html').click();
  await p.waitForFunction(()=>sent.some(x=>x.op==='exportHtml'));
  const html=await p.evaluate(()=>sent.find(x=>x.op==='exportHtml').html);
  assert.match(html,/\\misspelled/);
  assert.doesNotMatch(html,/RillmarkUnknownTeX|mac-tex-unknown|tex-issue|未识别的命令/);
  assert.equal(await source(),'A $x+\\misspelled$ here.');
});
