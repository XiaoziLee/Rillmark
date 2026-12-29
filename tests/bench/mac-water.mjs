import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from '../browser.mjs';

const name='喷泉的一秒钟.md',text=readFileSync('docs/'+name,'utf8');
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(({name,text})=>rillNative({type:'opened',documentId:1,name,text}),{name,text});
  const pristine=async()=>assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  const shot=async name=>{
    await p.evaluate(async()=>{await document.fonts.ready;for(let n=0;n<3;n++)await new Promise(requestAnimationFrame)});
    const last=await q('#paper tbody tr').last().boundingBox();
    assert.ok(last.y+last.height<p.viewportSize().height-28,JSON.stringify(last));
    await p.screenshot({path:'test-results/water-'+name+'.png',animations:'disabled'});
  };
  assert.equal(await q('#paper p math').count(),4);
  assert.equal(await q('math[display=block]').count(),2);
  assert.equal(await q('#paper msqrt').count(),1);
  assert.equal(await q('#paper .syntax-keyword').first().textContent(),'let');
  await q('#paper msqrt').hover();
  await shot('reading');
  await q('.mac-tex-open').last().click();
  assert.equal(await f.evaluate(el=>el.selectionStart), (await f.inputValue()).lastIndexOf('\n$$'));
  await shot('tex');
  await k.insertText('+4');
  await k.press('Meta+z');await k.press('Escape');await pristine();
  await k.press('Meta+End');
  const cell=q('.grid-editor input:focus');
  assert.equal(await cell.inputValue(),'落入水面');
  await k.insertText('🌙');await k.press('Backspace');
  await k.press('Meta+z');assert.equal(await cell.inputValue(),'落入水面🌙');
  await k.press('Meta+Shift+z');await pristine();
  await k.press('Meta+Home');await k.insertText('新');
  assert.equal(await p.evaluate(()=>serialized()),text.replace('# 喷泉','# 新喷泉'));
  await k.press('Meta+z');await pristine();
  console.log('Fountain manuscript passed equation hover, code, table undo, heading entry and original byte checks');
},{width:824,height:1170});
