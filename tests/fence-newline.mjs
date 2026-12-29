import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await k.insertText('~~~rust');
  await k.press('Enter');
  await k.insertText('fn main() {}');
  await k.press('ArrowLeft');
  await k.press('Enter');
  assert.equal(await f.inputValue(),'~~~rust\nfn main() {\n    \n}\n~~~');
  await k.insertText('let x = "🚀";');
  await k.press('Enter');
  await k.insertText('// comment {');
  await k.press('Enter');
  await k.insertText('x');
  assert.equal(await f.inputValue(),'~~~rust\nfn main() {\n    let x = "🚀";\n    // comment {\n    x\n}\n~~~');
  await k.press('Control+Enter');
  assert.equal(await q('.syntax-comment').textContent(),'// comment {');
  await k.insertText('~~~python');
  await k.press('Enter');
  await k.insertText('if valid:');
  await k.press('Enter');
  await k.insertText('do_it()');
  assert.equal(await f.inputValue(),'~~~python\nif valid:\n    do_it()\n~~~');
  await k.press('Shift+Enter');
  assert.equal(await f.inputValue(),'~~~python\nif valid:\n    do_it()\n\n~~~');
  await k.press('Control+z');
  assert.equal(await f.inputValue(),'~~~python\nif valid:\n    do_it()\n~~~');
});
console.log('Code newline copies indentation, splits pairs, respects comments and leaves Shift+Enter literal');
await test(async(p,k,f,q)=>{
  const load=async prefix=>{
    const text='~~~rust\n'+prefix.replace('|','')+'\n~~~';
    const at=8+prefix.indexOf('|');
    await p.evaluate(({text,at})=>{loadFile({name:'code.md',text});draw(at)},{text,at});
    return {text,at};
  };
  for(const [before,after] of [
    ['fn f(){  |  }','fn f(){\n    |\n}'],
    ['fn f(){ // start |','fn f(){ // start \n    |'],
    ['  fn f(){\n      call();| }','  fn f(){\n      call();\n  |}'],
    ['let s = "🪐{|}";','let s = "🪐{\n|}";']
  ]){
    const {text,at}=await load(before);
    await k.press('Enter');
    assert.equal(await f.inputValue(),'~~~rust\n'+after.replace('|','')+'\n~~~');
    assert.equal(await f.evaluate(el=>el.selectionStart),8+after.indexOf('|'));
    await k.press('Control+z');
    assert.equal(await f.inputValue(),text);
    assert.equal(await f.evaluate(el=>el.selectionStart),at);
  }
});
console.log('Code newline uses the owning opener, supports trailing comments and restores exact caret on undo');
