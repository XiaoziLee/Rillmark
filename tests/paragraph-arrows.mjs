import {test} from './browser.mjs';
import assert from 'node:assert/strict';
for(const large of [false,true])await test(async(p,k,f,q)=>{
  const text='天高云淡星河长\n\n短\n\n山高水远星月明\n\n天高云淡星河长\n\n';
  await p.evaluate(async({large,text})=>{
    if(large)await webOpen(new File([text,'天地\n\n'.repeat(310000)],'长稿.md'));
    else loadFile({name:'稿.md',text});
    draw(4);
  },{large,text});
  const field=()=>p.evaluate(()=>[active.field.value,active.field.selectionStart,active.field===document.activeElement]);
  await k.press('ArrowDown');assert.deepEqual(await field(),['短',1,true]);
  await k.press('ArrowDown');assert.deepEqual(await field(),['山高水远星月明',4,true]);
  await k.press('ArrowDown');assert.deepEqual(await field(),['天高云淡星河长',4,true]);
  await k.press('ArrowUp');assert.deepEqual(await field(),['山高水远星月明',4,true]);
  await k.press('ArrowLeft');
  await k.press('ArrowUp');assert.deepEqual(await field(),['短',1,true]);
  await k.press('ArrowUp');assert.deepEqual(await field(),['天高云淡星河长',3,true]);
  await k.press('Shift+ArrowDown');
  assert.equal((await field())[0],'天高云淡星河长');
  assert.equal(await p.evaluate(()=>dirty),false);
  await f.evaluate(el=>el.setSelectionRange(2,2));
  await k.press('ArrowDown');await k.insertText('篇');
  assert.equal((await field())[0],'短篇');
  await k.press('Control+z');await p.waitForFunction(()=>!dirty);
  assert.equal(await p.evaluate(()=>state.text.slice(0,25)),text.slice(0,25));
});
await test(async(p,k,f,q)=>{
  const body='甲乙丙丁戊己庚辛壬癸'.repeat(12);
  await p.evaluate(body=>{
    loadFile({name:'窄窗口.md',text:'壹贰叁肆\n\n'+body+'\n\n壹贰叁肆\n\n👩‍💻👨‍👩‍👧‍👦🌏a'});
    draw(2);
  },body);
  const at=()=>f.evaluate(el=>el.selectionStart);
  await k.press('ArrowDown');assert.equal(await f.inputValue(),body);assert.equal(await at(),2);
  await k.press('ArrowDown');assert.equal(await f.inputValue(),body);assert((await at())>2);
  await f.evaluate(el=>el.setSelectionRange(el.value.length-1,el.value.length-1));
  await k.press('ArrowDown');assert.equal(await f.inputValue(),'壹贰叁肆');
  await f.evaluate(el=>el.setSelectionRange(2,2));await k.press('ArrowDown');
  const inside=await f.evaluate(el=>Array.from(new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(el.value),s=>s.index)
    .concat(el.value.length).includes(el.selectionStart));
  assert(inside);
  await f.dispatchEvent('compositionstart');await k.press('ArrowUp');
  assert.equal(await f.inputValue(),'👩‍💻👨‍👩‍👧‍👦🌏a');await f.dispatchEvent('compositionend');
},{width:396,height:700});
console.log('Vertical column across short, wrapped, wide and virtual paragraphs, saved source and IME guard');
