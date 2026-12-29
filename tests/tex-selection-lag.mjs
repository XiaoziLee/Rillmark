import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await k.insertText('见 \\(x^2\\)');
  await q('#inline').click();await q('#paper msup').click();
  await k.insertText('+a');await k.press('Control+z');
  const macLine=process.platform==='darwin'&&p.context().browser().browserType().name()!=='chromium';
  await k.press(macLine?'Meta+ArrowRight':'End');await k.insertText(' 补充 \\(\\sqrt{3}\\)');
  // A native select event from restoring undo selection can be delivered
  // after the next insertion. The event does not carry its old coordinates.
  await f.evaluate(el=>el.dispatchEvent(new Event('select',{bubbles:true})));
  assert.equal(await q('.typeset msqrt').count(),1);
  await f.evaluate(el=>el.setSelectionRange(1,6));
  await q('.typeset').waitFor({state:'detached'});
  assert.equal(await f.inputValue(),'见 \\(x^2\\) 补充 \\(\\sqrt{3}\\)');
});
