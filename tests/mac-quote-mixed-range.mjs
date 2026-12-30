import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const [prefix,bridge] of [
    ['> ### ','\n>\n> '],['> ','\n> ### '],['> ','\n>\n> - [x] '],
    ['> - [x] ','\n> - [ ] '],['> 9. ','\n> 10. '],['> - ','\n>   - '],
    ['> ','\n> > '],['> > ','\n> >\n> > '],['> > ','\n>\n> '],
    ['> 1. ','\n>\n> ### '],['> > - [ ] ','\n>\n> ']
  ]){
    const before=prefix+'River🌊',after='湖水 **bright**',text=before+bridge+after;
    const a=before.length,b=a+bridge.length;
    const check=async(anchor,focus)=>{
      const info=await p.evaluate(()=>{
        const {start,field,node}=active;
        const view=node.querySelector('.mac-structured blockquote');
        return [start+field.selectionStart,start+field.selectionEnd,
          field.selectionStart===field.selectionEnd?'':field.selectionDirection,
          !!view,!!view?.querySelector('.mac-text-selection')];
      });
      assert.deepEqual(info,[Math.min(anchor,focus),Math.max(anchor,focus),
        anchor===focus?'':anchor>focus?'backward':'forward',true,anchor!==focus],JSON.stringify(text));
    };
    for(const back of [false,true]){
      const [anchor,focus,next,prev]=back?[b,a,'Left','Right']:[a,b,'Right','Left'];
      await p.evaluate(({text,anchor})=>{loadFile({name:'River.md',text});draw(anchor)},{text,anchor});
      await check(anchor,anchor);
      await k.press('Shift+Arrow'+next);await check(anchor,focus);
      await k.press('Shift+Arrow'+next);await check(anchor,focus+(back?-2:1));
      await k.press('Shift+Arrow'+prev);await check(anchor,focus);
      await k.press('Shift+Arrow'+prev);await check(anchor,anchor);
      await k.press('Shift+Arrow'+next);await check(anchor,focus);
      if(back)await k.press('Backspace');else await k.insertText('和');
      const joined=before+(back?'':'和')+after;
      assert.equal(await p.evaluate(()=>serialized()),joined);
      await k.press('Meta+z');await check(anchor,focus);
      assert.equal(await p.evaluate(()=>serialized()),text);
      await k.press('Meta+Shift+z');
      assert.equal(await p.evaluate(()=>serialized()),joined);
    }
  }
},{width:810,height:720});
console.log('Quoted titles, tasks, numbered lists and nested quotes share one visible Shift-arrow break');
