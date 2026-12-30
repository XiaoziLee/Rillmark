// Use the same two literal fractions. One keyboard edit before them
// must leave both visible and preserve click targets in document offsets.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from '../browser.mjs';

const final=(await readFile('docs/mac-0.33.16/Tides.md','utf8')).trimEnd();
const title='A morning tide',quote='How far did the water rise between sunrise and noon?';
const old=String.raw`\frac{1}{2}`,revised=String.raw`\frac{3}{4}`;
const line='the tide rose $'+old+'$ m in the first hour and another $'+old+'$ m by noon.';
const prefix='At the pier, ';
const before='### '+title+'\n\n> '+quote+'\n\n'+prefix+line;
await test(async(p,k,f,q)=>{
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const capture=async(label,height)=>{
    await p.evaluate(async()=>{
      await document.fonts.ready;
      for(let n=0;n<3;n++)await new Promise(r=>requestAnimationFrame(r));
    });
    await p.screenshot({path:'test-results/tides-'+label+'.png',animations:'disabled',
      clip:{x:0,y:36,width:850,height}});
  };
  const source=()=>p.evaluate(()=>serialized());
  await p.evaluate(()=>rillNative({type:'opened',name:'Tides.md',text:'',documentId:1}));
  await f.focus();await k.type('### ');
  assert.ok(await q('.mac-structured h3').isVisible());
  await k.insertText(title);await k.press('Enter');await k.type('> ');
  assert.ok(await q('.mac-structured blockquote').isVisible());
  await k.insertText(quote);await k.press('Enter');await k.press('Enter');
  await k.insertText(line);await k.press('Meta+ArrowLeft');
  await p.waitForFunction(()=>active.field.selectionStart===0&&paper.querySelectorAll('mfrac').length===2);
  await p.evaluate(()=>{window.fractions=[...paper.querySelectorAll('mfrac')]});
  await k.insertText(prefix);
  assert.ok(await p.evaluate(()=>fractions.every(node=>node.isConnected)));
  assert.equal(await source(),before);
  await q('.inline-sheet mfrac').nth(1).click();
  assert.deepEqual(await f.evaluate(el=>[active.start+el.selectionStart,el.value.slice(el.selectionStart,el.selectionEnd)]),
    [before.lastIndexOf(old),old]);
  if(process.argv.includes('--retype')){
    const replaced=value=>before.slice(0,before.lastIndexOf(old))+value+
      before.slice(before.lastIndexOf(old)+old.length);
    const draft=async value=>{
      assert.equal(await source(),replaced(value));
      assert.equal(await q('.inline-sheet mfrac').count(),1);
      assert.equal(await q('.inline-sheet .mac-inline-tex').textContent(),value);
      assert.ok(await f.evaluate(el=>el===document.activeElement));
    };
    await k.press('Backspace');await draft('');
    await k.press('Meta+z');assert.equal(await source(),before);
    assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),old);
    await k.press('Backslash');await draft('\\');
    await k.type('fra');
    await q('.math-option[aria-selected=true] mfrac').waitFor();
    await capture('command',276);
    await k.press('Tab');
    await k.type('3');await k.press('Tab');await k.type('4');await k.press('Tab');
    await draft(revised);
  }else await k.insertText(revised);
  await q('.mac-tex-float mfrac').waitFor();
  await capture('editing',232);
  if(!process.argv.includes('--retype')){
    await k.press('Meta+z');assert.equal(await source(),before);
    await k.press('Meta+Shift+z');
  }
  assert.equal(await source(),final.split('\n\n$$')[0]);
  await k.press('Escape');
  await q('#paper p mfrac').last().click();await k.press('Meta+ArrowRight');
  await k.press('Enter');
  await k.insertText(final.slice(final.indexOf('$$')));
  await k.press('Escape');
  assert.equal(await source(),final);
  assert.equal(await q('#paper p mfrac').count(),2);
  assert.equal(await q('#paper math[display=block] mfrac').count(),3);
  await capture('reading',282);
  await k.press('Meta+/');assert.equal(await f.inputValue(),final);
  await k.press('Meta+/');await k.press('Meta+s');
  assert.equal(await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1)?.text),final);
  console.log('Tide note retained both fractions, revised the second and saved the exact Markdown');
},{width:850,height:590});
