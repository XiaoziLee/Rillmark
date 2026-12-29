import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await q('#view').click();
  for(const kind of ['bracket','quote'])await q('#pair-'+kind).click();
  await k.press('Escape');await f.focus();
  const point=()=>f.evaluate(el=>[el.selectionStart,el.selectionEnd]);
  for(const [left,right,glyph] of [['(',')','👩🏽‍💻'],['"','"','e\u0301'],['[',']','🇨🇳']]){
    await k.type(left);
    assert.equal(await f.inputValue(),left+right);
    await k.insertText(glyph);
    assert.equal(await f.inputValue(),left+glyph+right);
    await k.press('Backspace');
    assert.equal(await f.inputValue(),left+right,'Only the grapheme should be removed');
    assert.deepEqual(await point(),[1,1]);
    await k.press('Backspace');
    assert.equal(await f.inputValue(),'','A separate Backspace should unpair');
  }
  const prevented=(inputType,data)=>f.evaluate((field,{inputType,data})=>{
    const e=new InputEvent('beforeinput',{inputType,data,bubbles:true,cancelable:true});
    e.preventDefault();
    field.dispatchEvent(e);
  },{inputType,data});
  await prevented('insertText','(');
  assert.equal(await f.inputValue(),'');
  await k.type('(');
  await prevented('deleteContentBackward',null);
  assert.equal(await f.inputValue(),'()');
  await k.insertText('👩🏽‍💻');await k.press('Backspace');
  await k.press('Control+z');
  assert.equal(await f.inputValue(),'(👩🏽‍💻)');
  await k.press('Control+y');
  assert.equal(await f.inputValue(),'()');
});
console.log('A handled grapheme deletion never also consumes its surrounding automatic pair');
