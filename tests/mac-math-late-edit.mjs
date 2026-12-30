import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mathSeek} from './helpers/mac-math-seek.mjs';

for(const inline of [false,true])await test(async(p,k,f,q)=>{
  const original=inline?'Area $\\sq{z}$ now.':'$$\\sq{z}\\label{last}$$';
  const next=original.replace('z','w');
  const preview=inline?'.inline-preview':'.equation-preview';
  const at=original.indexOf('z');
  await mathSeek(p,q,original+'\n\n',at);
  await p.evaluate(at=>{
    window.previousReply=releaseMath;
    window.releaseMath=null;
    active.field.setSelectionRange(at,at+1,'backward');
  },at);
  await k.insertText('w');
  await p.waitForFunction(()=>!!window.releaseMath&&pageEdits.size===1);
  await f.evaluate((el,at)=>el.setSelectionRange(at,at+1,'backward'),at);
  await p.evaluate(()=>previousReply(true));
  const read=()=>p.evaluate(()=>{
    const f=active.field;
    return [f===initialField,f===document.activeElement,f.value,f.selectionStart,f.selectionEnd,f.selectionDirection,
      [...pageEdits].map(([i,c])=>[i,c.original,c.text]),dirty];
  });
  const expected=[true,true,next,at,at+1,'backward',[[39,original+'\n\n',next+'\n\n']],true];
  assert.deepEqual(await read(),expected);
  assert.equal(await q('.tex-issue,.tex-retry').count(),0);
  await q(preview+' [aria-busy=true]').waitFor();
  await p.evaluate(()=>releaseMath());
  await q(preview+' msup mi').filter({hasText:'w'}).waitFor();
  assert.deepEqual(await read(),expected);
  await p.evaluate(()=>{window.confirmed=mathIndex(flow.store);window.releaseMath=null});
  await k.press('Meta+z');
  await p.waitForFunction(()=>pageEdits.size===0&&!dirty);
  assert.equal(await f.inputValue(),original);
  assert.ok(await p.evaluate(()=>mathIndex(flow.store)===confirmed));
  await q(preview+' msup mi').filter({hasText:'z'}).waitFor();
  await k.press('Meta+Shift+z');
  await p.waitForFunction(()=>pageEdits.size===1&&dirty);
  assert.equal(await f.inputValue(),next);
  assert.ok(await p.evaluate(()=>mathIndex(flow.store)===confirmed&&!releaseMath));
  await q(preview+' msup mi').filter({hasText:'w'}).waitFor();
});
console.log('Late formula replies cannot overwrite Mac typing, supersede a fresh selection or contaminate undo history');
