import {test} from './browser.mjs';
import assert from 'node:assert/strict';

const stateOf=field=>field.evaluate(el=>[el.spellcheck,el.getAttribute('lang'),el.getAttribute('autocorrect')]);
await test(async(p,k,f,q)=>{
  const requests=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url());});
  await f.fill('编辑 English spelling');
  await f.evaluate(el=>{window.oldField=el;el.setSelectionRange(3,10,'backward');});
  assert.deepEqual(await stateOf(f),[false,null,'off']);
  await q('#view').click();
  const toggle=q('#spell-toggle'),language=q('#spell-language');
  assert.equal(await toggle.getAttribute('aria-pressed'),'false');
  assert.ok(await language.isDisabled());
  await toggle.click();
  assert.deepEqual(await stateOf(f),[true,await p.evaluate(()=>navigator.language),'off']);
  await language.selectOption('en-US');
  // Leave keyboard arrows to the host's native picker. On macOS the first
  // down arrow can open the popup instead of immediately selecting a row.
  assert.ok(await language.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',
    {bubbles:true,cancelable:true,key:'ArrowDown'}))));
  await language.selectOption('en-GB');
  assert.equal(await language.inputValue(),'en-GB');
  assert.ok(await q('#view-panel').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await k.press('Escape');
  assert.deepEqual(await stateOf(f),[true,'en-GB','off']);
  assert.ok(await f.evaluate(el=>el===window.oldField&&el===document.activeElement&&
    el.selectionStart===3&&el.selectionEnd===10&&el.selectionDirection==='backward'));
  await k.press('Control+/');
  assert.deepEqual(await stateOf(f),[false,null,'off']);
  await k.press('Control+/');
  assert.deepEqual(await stateOf(f),[true,'en-GB','off']);
  await k.press('Control+z');
  assert.equal(await f.inputValue(),'');
  await p.reload();
  await q('body[data-ready]').waitFor();
  assert.deepEqual(await stateOf(f),[true,'en-GB','off']);
  await f.fill('~~~rust\nfn main() {}\n~~~');
  assert.deepEqual(await stateOf(f),[false,null,'off']);
  await k.press('Escape');
  await q('#paper pre').click();
  assert.deepEqual(await stateOf(f),[false,null,'off']);
  const text='---\ntitle: hello\n---\n\n# 标题\n\n$$\na^2\n$$\n\n文字';
  await p.evaluate(text=>loadFile({name:'混合.md',text}),text);
  for(const [sel,enabled] of [['.metadata',false],['h1',true],['.math',false],['.paragraph',true]]) {
    await q('#paper '+sel).first().click();
    assert.deepEqual(await stateOf(f),[enabled,enabled?'en-GB':null,'off'],sel);
    await k.press('Escape');
  }
  await q('#view').click();
  await toggle.click();await k.press('Escape');
  await q('#paper .paragraph').click();
  assert.deepEqual(await stateOf(f),[false,null,'off']);
  assert.ok(await p.evaluate(text=>serialized()===text&&!dirty,text));
  assert.deepEqual(requests,[]);
},{width:340,height:490});

await test(async(p,k,f,q)=>{
  await p.evaluate(()=>localStorage.setItem('rillmark.spelling','{"enabled":true,"language":"invalid"}'));
  await p.reload();await q('body[data-ready]').waitFor();
  assert.deepEqual(await stateOf(f),[false,null,'off']);
  await p.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw Error('denied')}}));
  await p.reload();await q('body[data-ready]').waitFor();
  await q('#view').click();
  await q('#spell-toggle').click();
  assert.match(await q('#toast').textContent(),/本次/);
  await q('#spell-language').selectOption('fr-FR');
  await k.press('Escape');
  assert.deepEqual(await stateOf(f),[true,'fr-FR','off']);
  await p.evaluate(()=>document.querySelector('textarea').dispatchEvent(new CompositionEvent('compositionstart')));
  await f.fill('组合');
  await p.evaluate(()=>document.querySelector('textarea').dispatchEvent(new CompositionEvent('compositionend')));
  assert.equal(await f.inputValue(),'组合');
  assert.deepEqual(await stateOf(f),[true,'fr-FR','off']);
});
