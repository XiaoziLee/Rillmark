import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const doc='### Upstream **river**\n\n> A clear morning\n\n- [x] Bright waters\n\nBelow green banks';
  const hit=async(word,index)=>{
    const point=await p.evaluate(({word,index})=>{
      const it=document.createTreeWalker(paper,NodeFilter.SHOW_TEXT),r=document.createRange();
      while(it.nextNode()){
        const n=it.currentNode,pos=n.data.indexOf(word);
        if(pos<0||n.parentElement.closest('textarea'))continue;
        r.setStart(n,pos+index);r.collapse(true);
        const box=r.getBoundingClientRect();
        return [box.left,box.top+box.height/2];
      }
    },{word,index});
    assert.ok(point,word);return point;
  };
  const shift=async(word,index)=>{
    const [x,y]=await hit(word,index);
    await k.down('Shift');await p.mouse.click(x,y);await k.up('Shift');
  };
  const range=async(a,b)=>assert.deepEqual(await f.evaluate(el=>[
    active.start+el.selectionStart,active.start+el.selectionEnd,el.selectionDirection,el===document.activeElement,
    !!active.node.querySelector('.mac-text-selection')]),[Math.min(a,b),Math.max(a,b),b<a?'backward':'forward',true,true]);
  for(const dense of [false,true])for(const back of [false,true]){
    const text=doc+(dense?'\n\nNext paragraph.'.repeat(3300):'');
    const a=text.indexOf('Upstream')+3,b=text.indexOf('banks')+2,m=text.indexOf('morning')+3;
    const anchor=back?b:a,focus=back?a:b;
    await p.evaluate(({text,anchor})=>{loadFile({name:'Water.md',text});draw(anchor)},{text,anchor});
    await shift('morning',3);await range(anchor,m);
    if(back)await shift('Upstream',3);else await shift('banks',2);
    await range(anchor,focus);
    assert.equal(await q('.inline-sheet .mac-live-task:checked').count(),1);
    assert.equal(await q('.inline-sheet h3 strong').textContent(),'river');
    await k.insertText('水');
    assert.ok(await p.evaluate(s=>serialized()===s,text.slice(0,a)+'水'+text.slice(b)));
    await k.press('Meta+z');await range(anchor,focus);
    assert.ok(await p.evaluate(s=>serialized()===s&&!dirty,text));
    await shift('morning',3);await range(anchor,m);
  }
},{width:830,height:780});
console.log('Repeated Shift clicks retain the original Mac paragraph anchor across styled text, a task, undo and virtualization');
