import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';
import {startPreedit} from './helpers/preedit.mjs';

await test(async(p,k,f,q)=>{
  const {cell,expect,open,select,menu}=await macCells(p,k,q);
  await p.evaluate(()=>state.inline=true);
  for(const mode of ['short','dense','fragment','paged']){
    const raw='月🌙\\|光<BR />**Wood** $',visible=raw.replace('\\|','|').replace('<BR />','\n');
    const at=visible.length,old='\\frac{\\sin\\theta}{\\cos\\theta}',now='\\tan\\theta',end='$ / $a$';
    const check=await open(mode,raw+old+end);
    await select(at,at+old.length,'backward');await q('.inline-preview mfrac').waitFor();
    await k.type(now);
    await check(raw+now+end);await expect(visible+now+end,at+now.length);
    await k.press('Meta+z');await expect(visible+old+end,at,at+old.length,'backward');
    await check(raw+old+end);
    await menu('redo');await expect(visible+now+end,at+now.length);
    await check(raw+now+end);
    // A second branch, even if keyboard movement ends at the same caret.
    await menu('undo');await expect(visible+old+end,at,at+old.length);
    await k.type('abc');await k.press('ArrowLeft');await k.press('ArrowRight');
    await k.type('def');await check(raw+'abcdef'+end);
    await menu('undo');await expect(visible+'abc'+end,at+3);await check(raw+'abc'+end);
    await k.type('ghi');await menu('undo');await expect(visible+'abc'+end,at+3);
    await menu('undo');await expect(visible+old+end,at,at+old.length);
    await check(raw+old+end);

    // A character already present to the right makes the minimal diff ambiguous.
    // A pipe also expands to two bytes of Markdown. Keep the original range.
    const plain=await open(mode,'aaaa / tail');
    await select(1);await k.type('aa|z');
    await expect('aaa|zaaa / tail',5);await plain('aaa\\|zaaa / tail');
    await menu('undo');await expect('aaaa / tail',1);await plain('aaaa / tail');
    await menu('redo');await expect('aaa|zaaa / tail',5);
    await k.insertText(' pasted ');await k.type('rain');
    await menu('undo');await expect('aaa|z pasted aaa / tail',13);
    await menu('undo');await expect('aaa|zaaa / tail',5);
    await k.type('OK');
    const ime=await startPreedit(p);
    await ime.compose('yun');await ime.commit('云');
    await k.type('day');
    await menu('undo');await expect('aaa|zOK云aaa / tail',8);
    await menu('undo');await expect('aaa|zOKaaa / tail',7);
    await menu('undo');await expect('aaa|zaaa / tail',5);
    await plain('aaa\\|zaaa / tail');
    assert.equal(await cell.evaluate(el=>el.selectionStart),5);
  }
  // A timer gap and a save started from the menu (no keydown or blur)
  // must both break the run. Editing may continue before the reply.
  await open('short','time');
  await select(4);await k.type('ab');await p.waitForTimeout(720);
  await k.type('cd');await menu('undo');await expect('timeab',6);
  await k.type('ef');
  await p.evaluate(()=>{
    window.ipc={postMessage:raw=>{const m=JSON.parse(raw);if(m.op==='save')window.snapshot=m.text}};
    saveFile();
  });
  await k.type('gh');
  assert.equal(await p.evaluate(()=>snapshot.endsWith('| timeabef |\r\n')),true);
  await p.evaluate(()=>rillNative({type:'saved',name:'Sky.md'}));
  await menu('undo');await expect('timeabef',8);
  assert.ok(await p.evaluate(()=>serialized()===snapshot&&!dirty));
  await menu('undo');await expect('timeab',6);
  await menu('redo');await expect('timeabef',8);
  await menu('redo');await expect('timeabefgh',10);
});
console.log('Continuous Mac table typing undoes in one step and keeps selection, cursor moves, paste, composition and branches distinct');
