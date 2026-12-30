import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const row='> abcdefghijklmnop';
  for(const count of [8,190])for(const sep of ['\n>\n','\n> \n','\n']){
    const text=Array(count).fill(row).join(sep);
    const step=sep.length+row.length;
    const end=await p.evaluate(({text,step,sep})=>{
      loadFile({name:'Shift.md',text});
      return blocks[0].quotePart?blocks[0].end:text.indexOf(sep,3*step);
    },{text,step,sep});
    for(const back of [false,true]){
      const move=back?'Up':'Down',reverse=back?'Down':'Up',d=back?-step:step;
      const origin=end-11+(back?step:0);
      await p.evaluate(at=>draw(at),origin);
      const check=async i=>{
        const [x,y,direction,live]=await p.evaluate(()=>[active.start+active.field.selectionStart,
          active.start+active.field.selectionEnd,active.field.selectionDirection,
          !!active.node.querySelector('.mac-structured blockquote')]);
        assert.deepEqual([x,y],[Math.min(origin,origin+i*d),Math.max(origin,origin+i*d)]);
        if(i)assert.equal(direction,back?'backward':'forward');
        assert.ok(live);
      };
      for(const n of [1,2,3]){await k.press('Shift+Arrow'+move);await check(n)}
      for(const n of [2,1,0]){await k.press('Shift+Arrow'+reverse);await check(n)}
      await k.press('Shift+Arrow'+move);await check(1);
      await k.press('Backspace');
      const expected=text.slice(0,Math.min(origin,origin+d))+text.slice(Math.max(origin,origin+d));
      assert.equal(await p.evaluate(()=>serialized()),expected);
      await k.press('Meta+z');await check(1);
      assert.equal(await p.evaluate(()=>serialized()),text);
      await k.press('Escape');
    }
  }
},{width:820,height:740});
console.log('Shift Up and Down extend and retract across quoted paragraphs at the same screen column');
