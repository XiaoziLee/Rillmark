import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const separator of ['\n>\n','\n> \n','\n']){
    const line='> abcdefghijklmnop';
    const text=Array(160).fill(line).join(separator);
    const [left,right]=await p.evaluate(text=>{
      loadFile({name:'Columns.md',text});return [blocks[0].end-16,blocks[1].start+2];
    },text);
    for(const col of [0,3,8,15,16]){
      await p.evaluate(at=>draw(at),left+col);
      const at=()=>p.evaluate(()=>active.start+active.field.selectionStart);
      await k.press('ArrowDown');assert.equal(await at(),right+col);
      await k.press('ArrowUp');assert.equal(await at(),left+col);
      await k.press('Escape');
    }
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }
},{width:820,height:740});
console.log('Paragraph spacing never steals the last visible row of a Mac quote during vertical navigation');
