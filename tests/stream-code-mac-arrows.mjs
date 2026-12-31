import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCode,atSeam,line,source} from './helpers/mac-long-code.mjs';

await test(async(p,k,f,q)=>{
  await macCode(p,q);await atSeam(p);
  const open=(text,pos)=>p.evaluate(async({text,pos})=>{
    if(text!==state.text)loadFile({name:'Arrows.md',text});
    draw(pos);await settleCode();
  },{text,pos});
  const check=async(pos,code=true)=>{
    assert.deepEqual(await f.evaluate(el=>[active.start+el.selectionStart,active.start+el.selectionEnd,
      active.node.classList.contains('mac-code-body'),el===document.activeElement,dirty]),
      [pos,pos,code,true,false]);
  };
  const move=async(key,at,code)=>{await k.press(key);await check(at,code)};
  const edge=source.indexOf(line(53)),before=source.indexOf(line(52));
  await open(source,before+13);
  await move('ArrowDown',edge+13);
  await move('ArrowUp',before+13);
  await move('Meta+ArrowRight',edge-1);
  await move('ArrowRight',edge);
  await move('ArrowLeft',edge-1);
  await move('ArrowRight',edge);
  await k.insertText('🌊');
  assert.equal(await p.evaluate(()=>serialized()),source.slice(0,edge)+'🌊'+source.slice(edge));
  await k.press('Meta+z');await check(edge);
  await move('ArrowLeft',edge-1);
  const first=source.indexOf(line(0)),last=source.indexOf(line(2899))+line(2899).length;
  await open(source,first+17);
  await move('ArrowUp',5,false);await move('ArrowDown',first+17);
  await open(source,last-8);
  await move('ArrowDown',source.indexOf('End'),false);await move('ArrowUp',last-8);
  await move('Meta+ArrowRight',last);
  await move('ArrowRight',source.indexOf('End'),false);

  // Reversing at a very short destination must recover the old column.
  await open(source.replace(line(53),'🌊'),before+24);
  await move('ArrowDown',edge+2);
  await move('ArrowUp',before+24);
  await p.setViewportSize({width:380,height:540});
  await open(source,before+2);
  await k.press('ArrowDown');
  const position=()=>p.evaluate(()=>active.start+active.field.selectionStart);
  assert.ok(await position()>before+2&&await position()<edge-1,'first wrap stays on this physical line');
  await open(source,edge-4);
  await k.press('ArrowDown');
  assert.ok(await position()>=edge&&await position()<edge+32);
  await move('ArrowUp',edge-4);
  await k.press('Shift+ArrowRight');
  assert.equal(await f.evaluate(el=>el.selectionEnd-el.selectionStart),1);
  assert.equal(await p.evaluate(()=>serialized()),source);
  // A virtual wrap inside a physical line has no newline to traverse.
  // The complete emoji on either side is a single arrow stop.
  const head='~~~js\n',lineText='x'.repeat(4094)+'🌊🪐'+'x'.repeat(54000);
  const single=head+lineText+'\n~~~\n\n'+source,split=head.length+4096;
  await open(single,split);
  await check(split);
  assert.equal(await p.evaluate(()=>active.start),split);
  await move('ArrowLeft',split-2);
  await p.evaluate(at=>draw(at,at,{left:true}),split);
  await move('ArrowRight',split+2);
  assert.equal(await p.evaluate(()=>serialized()),single);
},{width:1040,height:700});
// The first visible code fragment ends with a tab followed by eight
// letters to the caret. The next starts with four literal spaces. The
// same screen column has a different UTF-16 offset at each tab width.
for(const [setting,width] of [[undefined,2],[2,2],[4,4],[8,8]])await test(async(p,k,f,q)=>{
  await macCode(p,q,'wrap',setting);
  const text=source.replace(line(52),'\t'+line(52).slice(1)).replace(line(53),'    '+line(53));
  const before=source.indexOf(line(52)),edge=source.indexOf(line(53));
  await p.evaluate(async({text,pos})=>{
    loadFile({name:'Columns.md',text});draw(pos);await settleCode();
  },{text,pos:before+9});
  const check=async pos=>assert.deepEqual(await f.evaluate(el=>[getComputedStyle(el).tabSize,
    active.start+el.selectionStart,active.start+el.selectionEnd,el===document.activeElement,
    active.node.classList.contains('mac-code-body'),dirty]),[String(width),pos,pos,true,true,false]);
  await check(before+9);
  await k.press('ArrowDown');await check(edge+8+width);
  await k.press('ArrowUp');await check(before+9);
  assert.equal(await p.evaluate(()=>serialized()),text);
},{width:1040,height:700});
console.log('Arrow keys cross long Mac code seams once, preserving the visual column, wraps, tabs and prose boundaries');
