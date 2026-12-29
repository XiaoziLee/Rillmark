import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,pos)=>p.evaluate(({text,pos})=>{
    loadFile({name:'计划.md',text});if(pos!=null)draw(pos);
  },{text,pos});
  const verify=async(text,pos=text.length)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),el.selectionStart+active.start,el.selectionEnd+active.start,document.activeElement===el
  ]),[text,pos,pos,true]);
  await f.focus();await k.type('> ### ');await k.insertText('清晨');await k.press('Enter');
  await k.type('- ');await k.insertText('甲');
  const a='> ### 清晨\n>\n> - 甲';
  await verify(a);
  const items=q('.mac-structured blockquote li');
  assert.deepEqual(await items.allTextContents(),['甲']);
  assert.equal(await q('.mac-structured blockquote h3').textContent(),'清晨');
  await k.press('Enter');await k.insertText('乙');
  const b=a+'\n> - 乙';
  await verify(b);assert.deepEqual(await items.allTextContents(),['甲','乙']);
  await k.press('Enter');await k.press('Enter');
  await verify(b+'\n>\n> ');
  await k.press('Meta+z');await verify(b+'\n> - ');
  await k.press('Meta+Shift+z');await verify(b+'\n>\n> ');
  await k.insertText('收笔');await k.press('Enter');await k.press('Enter');await k.insertText('正文');
  await verify(b+'\n>\n> 收笔\n\n正文');

  for(const prefix of ['> ','> > ']){
    const one=prefix+'3. 观察🌙';
    await open(one,one.length);await k.press('Enter');await k.insertText('记录');
    const two=one+'\n'+prefix+'4. 记录';
    await verify(two);
    assert.equal(await q('blockquote ol').getAttribute('start'),'3');
    await k.press('Shift+Enter');await k.insertText('补充');
    const soft=two+'\n'+prefix+'   补充';
    await verify(soft);assert.equal(await q('li .mac-list-soft').textContent(),'补充');
    await k.press('Enter');await k.insertText('检查');
    await verify(soft+'\n'+prefix+'5. 检查');assert.equal(await items.count(),3);
    await k.press('Meta+z');await k.press('Meta+z');await verify(soft);
    await k.press('Escape');assert.equal(await q('blockquote ol li').count(),2);
  }
  const old='> 8. 前半后半\n> 9. 下一项\n> 10. 末项\n>\n> 结论';
  const split='> 8. 前半\n> 9. 后半\n> 10. 下一项\n> 11. 末项\n>\n> 结论';
  await open(old,old.indexOf('后'));await k.press('Enter');await verify(split,split.indexOf('后'));
  await k.press('Meta+z');await verify(old,old.indexOf('后'));

  const geometry=()=>p.evaluate(async()=>{
    await document.fonts.ready;
    const points=[],walk=document.createTreeWalker(paper,NodeFilter.SHOW_TEXT);
    for(let t;t=walk.nextNode();){
      if(!/[甲乙丙丁终]/.test(t.data)||t.parentElement.closest('textarea'))continue;
      const r=new Range();r.selectNodeContents(t);
      const {left,top}=r.getBoundingClientRect();
      points.push([t.data.trim(),Math.round(left),Math.round(top)]);
    }
    return points;
  });
  for(const source of [
    '> ### 甲\n>\n> - 乙\n> - 丙\n>\n> 丁',
    '> 甲\n>\n> 3. 乙\n> 4. 丙\n>    丁',
    '> - [x] 甲\n> - [ ] 乙',
    '> - 甲\n>\n>   乙',
    '> > - 甲\n> > - 乙',
    '> - 甲\n>   - 乙\n> - 丙',
    '> - 甲\n>\n> 1. 乙'
  ]){
    await open(source+'\n\n终');
    const original=await geometry();
    assert.equal(original.length,source.match(/[甲乙丙丁]/g).length+1);
    await p.evaluate(pos=>draw(pos),source.length);
    assert.deepEqual(await geometry(),original,source);
    await k.press('Escape');
    assert.deepEqual(await geometry(),original,source);
  }
  const task='> ### 行程\n>\n> - [x] 带水';
  await open(task,task.length);await k.press('Enter');await k.insertText('带笔');
  const next=task+'\n> - [ ] 带笔';
  await verify(next);
  const boxes=q('blockquote .mac-live-task');
  assert.deepEqual(await boxes.evaluateAll(els=>els.map(e=>e.checked)),[true,false]);
  await boxes.last().click();await verify(next.replace('[ ]','[x]'));
  await k.press('Meta+z');await verify(next);
  await k.press('Meta+/');assert.equal(await f.inputValue(),next);assert.equal(await items.count(),0);
});
console.log('Mac quoted lists keep the rule through numbered returns, wrapped items, task toggles and two-stage exits');
