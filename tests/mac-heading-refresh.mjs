import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(12000);
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const parts=['# Field notes','[toc]','First','## River','> Water','## River','Last'];
  const raw=()=>'\ufeff'+parts.join('\r\n\r\n');
  const original=raw();
  await p.evaluate(text=>{
    rillNative({type:'opened',name:'River.md',text,documentId:130});
    rillNative({type:'menu',command:'mac-outline'});
    window.last=blocks.at(-1).node;
    const real=call;window.fullRenders=0;
    call=args=>{
      if(args.op==='render'&&args.text===state.text)window.fullRenders++;
      return real(args);
    };
  },original);
  const titles=q('#paper .doc-toc button');
  const verify=async expected=>{
    await p.waitForFunction(()=>document.querySelector('.outline-list')?.inert===false);
    assert.deepEqual(await titles.allTextContents(),expected);
    assert.deepEqual(await q('.outline-title').allTextContents(),expected);
    assert.equal(await p.evaluate(()=>serialized()),raw());
    assert.deepEqual(await p.evaluate(()=>[fullRenders,last.isConnected]),[0,true]);
  };
  const first=['Field notes','River','River'];
  await verify(first);
  await q('#paper h2').last().click();await k.press('Meta+ArrowRight');await k.insertText(' 🌙');
  const renamed=['Field notes','River','River 🌙'];
  parts[5]+=' 🌙';await verify(renamed);
  await k.press('Meta+z');parts[5]='## River';await verify(first);
  await k.press('Meta+ArrowRight');await k.insertText(' 🌙');parts[5]+=' 🌙';
  // Leave before the outline debounce. A second edit above the target
  // must move the jump destination while keeping its committed caption.
  await q('#paper blockquote p').click();await k.press('Meta+ArrowRight');
  await k.insertText(' level');parts[4]+=' level';
  await k.press('Escape');await verify(renamed);
  await q('#paper h2').first().click();await k.press('Meta+ArrowRight');
  await k.insertText(' **bank**');parts[3]+=' **bank**';
  await k.press('Escape');await verify(['Field notes','River bank','River 🌙']);
  await titles.last().click();
  assert.equal(await p.evaluate(()=>state.caret===state.text.lastIndexOf('## River')),true);
  await q('#paper h2').last().click();await f.fill('### Hill');await k.press('Escape');
  await p.waitForFunction(()=>document.querySelectorAll('.outline-title')[2]?.textContent==='Hill');
  assert.equal(await q('#paper h3').textContent(),'Hill');
  assert.equal(await titles.last().textContent(),'Hill');
  assert.equal(await p.evaluate(()=>last.isConnected),false);
  for(let i=0;i<4;i++)await k.press('Meta+z');
  await k.press('Escape');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[original,false]);
  assert.deepEqual(await titles.allTextContents(),first);
  // Restoring a draft by Undo also has to restore a live TOC offset.
  await q('#paper h2').last().click();await k.press('Meta+ArrowRight');await k.insertText(' again');
  await k.press('Meta+z');await q('#paper blockquote p').click();
  await k.press('Meta+ArrowRight');await k.insertText(' upstream');await k.press('Escape');
  await titles.last().click();
  assert.equal(await p.evaluate(()=>state.caret===state.text.lastIndexOf('## River')),true);
});
console.log('Mac title edits update the pinned outline, keep repeated TOC targets live and fall back on a level change');
