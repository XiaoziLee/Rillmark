import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=text=>p.evaluate(async text=>{
    loadFile({name:'Waves.md',text});await document.fonts.ready;
  },text);
  for(const [prefix,start] of [['9. ',9],['4) ',4],['- ',null],['* [ ] ',null],['1. [ ] ',1]]){
    const lines=Array.from({length:219},(_,i)=>prefix+'Wave '+i+' **echo** 🌊');
    const text='Intro\n\n'+lines.join('\n')+'\n\nEnd';
    await open(text);
    const read=()=>p.evaluate(()=>{
      const items=Array.from(paper.querySelectorAll('li'));
      return [items.length,Array.from(paper.querySelectorAll('ol'),o=>[items.indexOf(o.firstElementChild),o.start]),
        items.map(li=>li.getBoundingClientRect().top)];
    });
    const [count,ordinals,tops]=await read();
    assert.equal(count,lines.length);
    const first=await p.evaluate(()=>paper.querySelector('.list').querySelectorAll('li').length);
    assert.ok(first>1&&first<=128,prefix+' should bound the work per click');
    if(start!==null)assert.deepEqual(ordinals,ordinals.map(([i])=>[i,i+start]));
    for(let i=1;i<tops.length;i++)
      assert.ok(Math.abs((tops[i]-tops[i-1])-(tops[1]-tops[0]))<1,'spacing at '+i);
    const anchor=q('#paper li strong').nth(first);
    await anchor.scrollIntoViewIfNeeded();
    const box=await anchor.boundingBox();
    await p.mouse.click(box.x+1,box.y+box.height/2);
    const at=text.indexOf(lines[first])+lines[first].indexOf('echo');
    assert.equal(await p.evaluate(()=>active.start+active.field.selectionStart),at);
    assert.ok(await q('.mac-structured li').count()>0,prefix);
    assert.deepEqual((await read()).slice(0,2),[count,ordinals]);
    const row=await q('#paper li').nth(first).boundingBox();
    assert.ok(Math.abs(row.y-box.y)<12,'anchor stayed visible');
    await k.insertText('溪');
    assert.equal(await p.evaluate(()=>serialized()),text.slice(0,at)+'溪'+text.slice(at));
    await k.press('Meta+z');
    assert.equal(await p.evaluate(()=>serialized()),text);
    await k.press('Escape');
    if(prefix.includes('[')){
      await q('#paper input[type=checkbox]').nth(first).click();
      assert.equal(await p.evaluate(()=>serialized()),text.replace(lines[first],lines[first].replace('[ ]','[x]')));
      await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),text);
      await k.press('Escape');
    }
  }
  // Complex lists must keep their paragraph and nesting semantics.
  for(const variant of ['\n  - child','\n\n  second paragraph','\n  - [x] child']){
    const text=Array(181).fill('- Wave').join('\n')+variant;
    await open(text);
    assert.equal(await q('#paper>.list>ul>li').count(),181);
    assert.equal(await q('#paper li li').count(),variant.includes('child')?1:0);
    assert.equal(await q('#paper li p').count(),variant.includes('paragraph')?182:0);
    await p.evaluate(()=>draw(state.text.length));
    assert.equal(await q('.mac-structured li li').count(),variant.includes('child')?1:0);
    assert.equal(await q('.mac-list-follow').count(),variant.includes('paragraph')?1:0);
    assert.equal(await p.evaluate(()=>serialized()),text);
  }
},{width:800,height:740});
console.log('Long Mac lists preserve visible formatting, task targets, spacing and numbering during edits');
