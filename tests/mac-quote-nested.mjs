import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const check=async text=>assert.equal(await p.evaluate(()=>serialized()),text);
  await f.focus();await k.type('> abc');await k.press('Enter');
  await k.type('> nest');
  const inside='> abc\n>\n> > nest';
  await check(inside);await k.press('Enter');
  await check(inside+'\n> >\n> > ');
  const nested=q('.mac-structured blockquote blockquote');
  assert.equal(await nested.count(),1);
  assert.equal(await nested.textContent(),'nest');
  await k.press('Enter');await check(inside+'\n>\n> ');
  await k.insertText('返回');
  const expected=inside+'\n>\n> 返回';
  await check(expected);
  await k.press('Meta+z');await k.press('Meta+z');await check(inside+'\n> >\n> > ');
  await k.press('Meta+Shift+z');await k.press('Meta+Shift+z');await check(expected);

  const text=inside+'\n> >\n> > 深🌜\n>\n> 返回';
  await p.evaluate(text=>loadFile({text,name:'层次.md'}),text);
  const geometry=()=>p.evaluate(async()=>{
    await document.fonts.ready;await new Promise(requestAnimationFrame);
    return Array.from(paper.querySelectorAll('blockquote p,.mac-quote-line'),el=>{
      const range=new Range();range.selectNodeContents(el);
      const box=range.getBoundingClientRect();
      return [el.textContent,box.x,box.y];
    });
  });
  const original=await geometry();
  assert.deepEqual(original.map(row=>row[0]),['abc','nest','深🌜','返回']);
  await q('#paper blockquote blockquote p').last().click();
  assert.equal(await nested.count(),1);
  assert.equal(await nested.textContent(),'nest深🌜');
  const active=await geometry();
  assert.equal(active.length,original.length);
  for(const [i,[label,x,y]] of original.entries()){
    assert.equal(active[i][0],label);
    assert.ok(Math.abs(x-active[i][1])<1&&Math.abs(y-active[i][2])<1,[label,x,y,...active[i]]);
  }
  await k.press('Meta+ArrowLeft');await k.press('ArrowLeft');
  assert.equal(await f.evaluate(el=>el.selectionStart),inside.length);
  await k.press('ArrowRight');await k.insertText('新');
  await check(text.replace('深','新深'));
  await k.press('Meta+z');await check(text);
  await k.press('Escape');assert.deepEqual(await geometry(),original);
  await k.press('Meta+/');assert.equal(await f.inputValue(),text);
});
console.log('Nested Mac quotes share one rule per level and retain exact spacing, Return, navigation and undo');
