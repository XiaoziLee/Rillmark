import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const prefix of ['','### ','> ','- [x] ','- 前一条\n- ',':smile: ']){
    const text=prefix+'[乙丙](#丁戊己)丁戊己';
    const pos=text.lastIndexOf('丁')+1;
    const point=await p.evaluate(text=>{
      loadFile({name:'相同字.md',text});
      const block=blocks[0],node=block.node.querySelector('a').nextSibling;
      const r=document.createRange();
      r.setStart(node,1);r.collapse(true);
      const box=r.getBoundingClientRect();
      return {pos:sourceOffset(block,node,1),x:box.left,y:box.top+box.height/2};
    },text);
    assert.equal(point.pos,pos,text);
    await p.mouse.click(point.x,point.y);
    assert.equal(await f.evaluate(el=>el.selectionStart),pos,text);
    await k.insertText('新');
    assert.equal(await p.evaluate(()=>serialized()),text.slice(0,pos)+'新'+text.slice(pos));
    await k.press('Meta+z');assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }
});
console.log('Mac clicks in prose after a link never resolve to the same characters inside its hidden address');
