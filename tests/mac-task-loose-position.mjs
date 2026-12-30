import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const shape=()=>p.evaluate(async()=>{
    await document.fonts.ready;await new Promise(requestAnimationFrame);
    const at=el=>{const {x,y,width,height}=el.getBoundingClientRect();return [x,y,width,height]};
    const boxes=Array.from(paper.querySelectorAll('input[type=checkbox]'));
    const letters=[];
    const t=document.createTreeWalker(paper,NodeFilter.SHOW_TEXT);
    while(t.nextNode()){
      const s=t.currentNode,first=s.data.search(/[核标补原尾]/);
      if(first>=0){
        const r=new Range();r.setStart(s,first);r.setEnd(s,first+1);letters.push(at(r));
      }
    }
    return {markers:boxes.map(input=>getComputedStyle(input.closest('li')).listStyleType),
      rects:[...boxes.map(at),...letters]};
  });
  for(const prefix of ['','> ','> > ']){
    const list=['- [x] 核对每月记录','  - [x] 标注缺测日期','  - [ ] 补全数据','','  原始数据分开保存。']
      .map(row=>row?prefix+row:prefix.trimEnd()).join('\n');
    const text=list+'\n\n尾段';
    for(const [width,size] of [[820,18],[432,22]]){
      await p.setViewportSize({width,height:720});
      await p.evaluate(({text,size})=>{loadFile({name:'Water.md',text});paper.style.fontSize=size+'px'},{text,size});
      const before=await shape();
      await p.evaluate(pos=>draw(pos),list.length);
      const after=await shape();
      assert.equal(after.rects.length,8);
      const same=(a,b)=>{
        assert.deepEqual(a.markers,['none','none','none']);
        assert.equal(a.rects.length,b.rects.length);
        a.rects.forEach((rect,i)=>rect.forEach((value,j)=>
          assert.ok(Math.abs(value-b.rects[i][j])<.75,JSON.stringify({prefix,width,i,j,before:a,after:b}))));
      };
      same(before,after);
      await q('.mac-live-task').last().click();
      assert.equal(await f.inputValue(),list.replace('[ ]','[x]'));same(await shape(),before);
      await k.press('Meta+z');await k.press('Escape');same(await shape(),before);
      await q('#paper input[type=checkbox]').first().click();
      assert.equal(await p.evaluate(()=>serialized()),text.replace('[x]','[ ]'));
      await k.press('Meta+z');assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
    }
  }
});
console.log('Mac tasks containing a nested list and a second paragraph keep a single checkbox and stable text rows');
