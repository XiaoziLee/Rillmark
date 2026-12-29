import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const positions=()=>p.evaluate(async()=>{
    await document.fonts.ready;await new Promise(requestAnimationFrame);
    return Array.from(paper.querySelectorAll('li > input[type=checkbox]'),box=>{
      const text=box.nextSibling;
      const range=new Range();
      const first=text.data.search(/\S/);
      range.setStart(text,first);range.setEnd(text,first+1);
      const letter=range.getBoundingClientRect(),r=box.getBoundingClientRect();
      const size=parseFloat(getComputedStyle(box.parentElement).fontSize);
      return {x:letter.x,y:letter.y,boxX:r.x,boxY:r.y,
        gap:(letter.x-r.right)/size,offset:(r.y+r.height/2-letter.y-letter.height/2)/size};
    });
  });
  const text='- [ ] 保留原图\n- [ ] 调整亮度';
  for(const size of [18,22,15]){
    await p.evaluate(({text,size})=>{loadFile({name:'亮度.md',text});paper.style.fontSize=size+'px'},{text,size});
    const before=await positions();
    assert.equal(before.length,2);
    const check=async()=>{
      const now=await positions();
      assert.equal(now.length,2);
      for(const [i,pos] of now.entries()){
        for(const axis of ['x','y','boxX','boxY'])
          assert.ok(Math.abs(pos[axis]-before[i][axis])<.75,[size,i,axis,pos[axis],before[i][axis]]);
        assert.ok(pos.gap>.35&&pos.gap<1.1,'visible gutter between box and text '+pos.gap);
        assert.ok(Math.abs(pos.offset)<.09,'checkbox center offset '+pos.offset);
      }
    };
    await p.evaluate(()=>draw(state.text.length));await check();
    await q('.mac-live-task').first().click();await check();
    await k.type('a');
    assert.equal(await f.inputValue(),text.replace('[ ]','[x]')+'a');
    await k.press('Meta+z');await check();
    await k.press('Meta+z');await check();
    await k.press('Escape');await check();
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }
});
console.log('Mac task checkbox centers and first letters stay in place across focus, toggle, typing, undo and blur');
