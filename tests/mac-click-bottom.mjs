import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const mark of ['> ','- ']){
    for(const suffix of ['',' [note](#tide)']){
      const text=Array.from({length:54},(_,i)=>mark+'Line '+i+' **water** '+suffix).join('\n');
      await p.evaluate(async text=>{
        loadFile({name:'Tide.md',text});await document.fonts.ready;
        scrollPane.scrollTop=scrollPane.scrollHeight;
      },text);
      const word=q('#paper strong').last(),box=await word.boundingBox();
      await p.mouse.click(box.x+1,box.y+box.height/2);
      assert.equal(await p.evaluate(()=>active.start+active.field.selectionStart),text.lastIndexOf('water'));
      const y=await p.evaluate(()=>paper.querySelector('.inline-caret')?.getBoundingClientRect().top);
      assert.ok(Math.abs(y-box.y)<6,mark+suffix+' caret moved from '+box.y+' to '+y);
      await k.press('Escape');
      assert.ok(Math.abs((await word.boundingBox()).y-box.y)<2,'Escape keeps the last line visible');
    }
  }
},{width:750,height:670});
console.log('The last line in a tall quote or list stays under the pointer through focus and Escape');
