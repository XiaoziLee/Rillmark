import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const start=async()=>{
    await p.evaluate(()=>loadFile({name:'段落.md',text:'首行\n\n下一段'}));
    await q('#paper p').first().click();
  };
  const box=()=>f.evaluate(el=>({
    height:el.clientHeight,content:el.scrollHeight,
    native:el.style.getPropertyValue('field-sizing')==='content',
    focused:el===document.activeElement
  }));
  const supported=await p.evaluate(()=>CSS.supports('field-sizing','content'));
  const full=async(expected=supported)=>{
    const b=await box();
    assert.ok(b.height>0&&b.content<=b.height+1,JSON.stringify(b));
    assert.equal(b.native,expected);
    assert.equal(b.focused,true);
    return b.height;
  };
  await start();
  const short=await full();
  await f.fill('一\n二\n三\n');
  assert.ok(await full()>short+24);
  await f.fill('小');
  assert.equal(await full(),short);
  await f.fill('宽度变化与连续输入。'.repeat(16));
  const wide=await full();
  await p.setViewportSize({width:360,height:720});
  assert.ok(await full()>wide);
  await f.fill('# 标题');
  await full(false);
  await f.fill('正文');
  await full();
  await f.dispatchEvent('compositionstart');
  await f.evaluate(el=>{
    el.value='中\n文\n预编辑';
    el.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}));
  });
  assert.equal(await p.evaluate(()=>state.text),'正文\n\n下一段');
  assert.ok(await full()>short+12);
  await f.dispatchEvent('compositionend');
  assert.equal(await p.evaluate(()=>state.text),'中\n文\n预编辑\n\n下一段');
  await f.fill('x'.repeat(8200));
  await full(false);
  await f.fill('正文');
  await full();
  await k.press('Control+/');
  await full(false);
  assert.equal(await f.inputValue(),'正文\n\n下一段');

  // Exercise the measured scrollHeight fallback even on engines shipping
  // the new CSS feature. Do not change feature detection outside this page.
  await p.addInitScript(()=>{
    const supports=CSS.supports.bind(CSS);
    CSS.supports=(...args)=>args[0]==='field-sizing'?false:supports(...args);
  });
  await p.evaluate(()=>loadFile({name:'下一稿.md',text:'正文'}));
  await p.reload();
  await q('body[data-ready]').waitFor();
  await start();
  const one=await full(false);
  await f.fill('甲\n乙\n丙');
  assert.ok(await full(false)>one+12);
  await f.fill('恢复');
  assert.equal(await full(false),one);
});
console.log('Ordinary textareas expand and shrink on input, wrapping and IME, with a measured sizing fallback');
