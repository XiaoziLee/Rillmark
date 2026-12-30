import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const [a,b] of [['$','$'],['\\(','\\)']]){
    const tex=String.raw`\frac{a}{b}`,term='（'+a+tex+b+'）。';
    const text='早晨'+term+'继续观察'+term+'记录';
    await p.evaluate(async text=>{
      loadFile({name:'Tides.md',text});draw(0);
      await document.fonts.ready;
      window.equations=[...paper.querySelectorAll('.inline-sheet mfrac')];
    },text);
    const same=()=>p.evaluate(()=>equations.length===2&&equations.every((node,i)=>
      node.isConnected&&node===paper.querySelectorAll('.inline-sheet mfrac')[i]));
    assert.ok(await same());
    await k.insertText('潮🌙');
    assert.ok(await same(),'a change before both equations keeps both typeset boxes');
    await k.type('Sea ');
    assert.ok(await same());
    const edited='潮🌙Sea '+text;
    assert.equal(await p.evaluate(()=>serialized()),edited);
    await q('.inline-sheet mfrac').nth(1).locator('mi').last().click();
    const range=()=>f.evaluate(el=>[el.selectionStart,el.value.slice(el.selectionStart,el.selectionEnd)]);
    const pos=edited.lastIndexOf(tex);
    assert.deepEqual(await range(),[pos,tex]);
    await k.insertText('z^2');
    assert.equal(await p.evaluate(()=>serialized()),edited.slice(0,pos)+'z^2'+edited.slice(pos+tex.length));
    assert.equal(await q('.inline-preview msup').count(),1);
    await k.press('Meta+z');
    assert.deepEqual(await range(),[pos,tex]);
    assert.equal(await p.evaluate(()=>serialized()),edited);
  }
  // Plain emphasis siblings are redrawn independently. Updating the
  // emphasized label must also rebase a later identical equation.
  for(const marker of ['**','*']){
    const tex='\\frac{3}{4}',fragment='\\('+tex+'\\)';
    const text='观测 '+marker+'上午'+marker+' '+fragment+'，下午 '+fragment+'。';
    await p.evaluate(text=>{
      loadFile({name:'Notes.md',text});draw(0);
      window.pair=[...paper.querySelectorAll('.inline-sheet mfrac')];
    },text);
    const live=()=>p.evaluate(()=>pair.length===2&&pair.every((m,i)=>
      m.isConnected&&m===paper.querySelectorAll('.inline-sheet mfrac')[i]));
    await k.insertText('潮🌙');
    assert.ok(await live());
    const after='潮🌙'+text.replace('上午','早晨七点');
    await f.fill(after);
    assert.ok(await live());
    assert.equal(await q('.inline-sheet '+(marker==='*'?'em':'strong')).textContent(),'早晨七点');
    await q('.inline-sheet mfrac').nth(1).click();
    assert.deepEqual(await f.evaluate(el=>[el.selectionStart,el.value.slice(el.selectionStart,el.selectionEnd)]),
      [after.lastIndexOf(tex),tex]);
    await k.insertText('n+1');
    assert.equal(await p.evaluate(()=>serialized()),after.slice(0,after.lastIndexOf(tex))+'n+1'+after.slice(after.lastIndexOf(tex)+tex.length));
    await k.press('Meta+z');
    assert.equal(await p.evaluate(()=>serialized()),after);
  }
  // A change to the punctuation glued to the formula must rebuild the
  // phrase. A retained old punctuation node would point to the wrong byte.
  await p.evaluate(()=>{
    loadFile({name:'Edge.md',text:'ABC $t$。结束'});draw(4);
    window.atom=paper.querySelector('math');
  });
  await k.insertText('（');
  assert.equal(await p.evaluate(()=>serialized()),'ABC （）$t$。结束');
  await f.fill('ABC （$t$。结束');
  assert.equal(await q('.inline-sheet .mac-math-phrase').textContent(),'（t。');
  assert.ok(await p.evaluate(()=>!atom.isConnected));
  await q('.inline-sheet mi').click();
  assert.deepEqual(await f.evaluate(el=>[el.selectionStart,el.selectionEnd]),[6,7]);
});
console.log('Typing beside equivalent formulas keeps both live nodes and rebases every click and punctuation offset');
