import {test} from './browser.mjs';
import assert from 'node:assert/strict';
const original='~~~rust\n甲🪐\n  乙\n\t丙\n~~~';
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'code.md',text}),original);
  await q('pre code').click();
  const a=original.indexOf('🪐'),b=original.indexOf('\t');
  await f.evaluate((el,[a,b])=>el.setSelectionRange(a,b,'backward'),[a,b]);
  const selection=()=>f.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]);
  await k.press('Tab');
  assert.equal(await f.inputValue(),'~~~rust\n    甲🪐\n      乙\n\t丙\n~~~');
  assert.deepEqual(await selection(),[a+4,b+8,'backward']);
  await k.press('Shift+Tab');
  assert.equal(await f.inputValue(),original);
  assert.deepEqual(await selection(),[a,b,'backward']);
  await f.evaluate(el=>el.select());
  await k.press('Shift+Tab');
  assert.equal(await f.inputValue(),'~~~rust\n甲🪐\n乙\n丙\n~~~');
  await k.press('Control+z');
  assert.equal(await p.evaluate(()=>serialized()),original);
  assert.equal(await p.evaluate(()=>dirty),false);
  await f.evaluate(el=>el.setSelectionRange(1,1));
  await k.press('Tab');
  assert.equal(await p.evaluate(()=>serialized()),original);
});
await test(async(p,k,f,q)=>{
  await p.evaluate(async text=>{
    await webPage(new File([text,'\n\n','padding\n\n'.repeat(250000)],'large.md'),0,true);
    await flow.jump({page:0,offset:text.indexOf('甲')});
  },original);
  await k.press('Tab');
  assert.equal(await f.inputValue(),original.replace('甲','    甲'));
  assert.equal(await p.evaluate(()=>pageEdits.size),1);
  await k.press('Control+z');
  assert.equal(await p.evaluate(()=>pageEdits.size),0);
  assert.equal(await f.inputValue(),original);
});
console.log('Code indentation keeps marker lines, selection direction and undo across virtual windows');
