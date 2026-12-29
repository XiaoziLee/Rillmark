import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// Expanding hidden Markdown delimiters between pointerdown and pointerup can
// move the second paragraph and retarget the ensuing click to the paper.
await test(async(p,k,f,q)=>{
  const text='开头 '+('**甲** '.repeat(36))+'尾部\n\n下一段目标';
  await p.evaluate(text=>{
    loadFile({name:'手势.md',text});
    draw(0);
  },text);
  await q('#paper .inline-sheet').waitFor();
  const next=q('#paper p').filter({hasText:'下一段目标'});
  const {x,y}=await next.boundingBox();
  await p.mouse.move(x+15,y+10);
  await p.mouse.down();
  await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  assert.ok(Math.abs((await next.boundingBox()).y-y)<1);
  await p.mouse.up();
  assert.equal(await f.inputValue(),'下一段目标');
  assert.deepEqual(await p.evaluate(()=>[document.activeElement===active.field,serialized(),dirty]),[true,text,false]);
},{width:620,height:760});
console.log('Pressing on the next paragraph keeps the projected line stable through pointerup');
