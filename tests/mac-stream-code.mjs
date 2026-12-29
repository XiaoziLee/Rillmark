import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {coldEdge} from './helpers/mac-cold-edge.mjs';
import {startPreedit} from './helpers/preedit.mjs';

await test(async(p,k,f,q)=>{
  const open=await coldEdge(p,q);
  const body='let s = "日🌙";',code='~~~rust\n'+body+'\n~~~';
  const layer=q('#paper .mac-code-layer');
  const verify=async(value=body)=>{
    assert.equal(await layer.textContent(),value);
    assert.equal(await layer.locator('.syntax-keyword').textContent(),'let');
    assert.ok(await p.evaluate(()=>active.field===document.activeElement&&
      active.node.classList.contains('mac-code-body')&&active.field.value===state.text.slice(active.start,active.end)));
  };
  await open('### 开篇\r\n\r\n> 暖风\r\n\r\n'+code.replaceAll('\n','\r\n'));
  await k.press('Meta+End');
  await p.waitForFunction(()=>indexReply&&!flow.reading&&!!active?.field);
  await f.evaluate(el=>{
    window.keep=el;
    const i=el.value.indexOf('🌙');
    el.setSelectionRange(i,i+2,'backward');
  });
  assert.equal(await layer.count(),0);
  await p.evaluate(()=>indexReply());
  await p.waitForFunction(()=>active?.contextChecked||!paper.hasAttribute('data-context-pending'));
  assert.deepEqual(await p.evaluate(()=>[active.block.kind,keep===active.field,!!paper.querySelector('h3'),
    keep.value.slice(keep.selectionStart,keep.selectionEnd),keep.selectionDirection,dirty]),
    ['code',true,true,'🌙','backward',false]);
  await verify();
  const {compose,commit}=await startPreedit(p);
  await compose('guang');
  assert.ok(await layer.isHidden());
  await commit('光');
  await verify(body.replace('🌙','光'));
  assert.ok(await p.evaluate(()=>pageEdits.get(39).text.endsWith('~~~rust\r\nlet s = "日光";\r\n~~~')));
  await k.press('Meta+z');
  await p.waitForFunction(()=>!dirty&&!flow.reading);
  await verify();
  await f.evaluate(el=>el.setSelectionRange(8,8));
  await layer.waitFor();
  await k.press('Backspace');
  assert.ok(await p.evaluate(()=>!dirty));
  await f.evaluate(el=>el.setSelectionRange(el.value.lastIndexOf('\n'),el.value.lastIndexOf('\n')));
  await layer.waitFor();
  await k.press('Delete');
  await layer.waitFor({state:'detached'});
  assert.equal(await f.inputValue(),code);
  await k.press('Escape');
  const token=q('pre .syntax-string');
  await token.last().click();
  await verify();
  await k.press('Meta+a');
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),body);
  await q('.editing .fence-language').selectOption('javascript');
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),body);
  await k.press('Meta+z');await p.waitForFunction(()=>!dirty&&!flow.reading);
  assert.equal(await f.inputValue(),code);

  // A virtual viewport backed by an ordinary string uses the same bounded
  // code surface and preserves the original BOM and line endings on undo.
  const dense='\ufeff'+code+'\n\n'+'一段文字。\n\n'.repeat(3600);
  await p.evaluate(text=>rillNative({type:'opened',name:'行间.md',documentId:88,text}),dense);
  assert.ok(await p.evaluate(()=>state.dense&&!state.large));
  await q('pre .syntax-string').first().click();await verify();
  await k.press('Meta+a');await k.insertText('let a = 10;');
  await verify('let a = 10;');
  await k.press('Meta+z');
  assert.equal(await p.evaluate(()=>serialized()),dense);
},{width:810,height:530});
console.log('Mac complete virtual code blocks retain highlighting, backward ranges, IME, delimiter guards and language history');
