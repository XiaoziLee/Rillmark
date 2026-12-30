import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const select=left=>k.press('Meta+Shift+Arrow'+(left?'Left':'Right'));
  const range=()=>f.evaluate(el=>[active.start+el.selectionStart,active.start+el.selectionEnd,
    el.selectionDirection,!!active.node.querySelector('.mac-structured')]);
  const open=(text,pos)=>p.evaluate(({text,pos})=>{loadFile({name:'Choice.md',text});draw(pos)},{text,pos});
  for(const [before,after] of [
    ['- [x] apples\n- [ ] ','\n- [x] berries'],['### ',''],['### ',' ###'],
    ['> River\n>\n> ','\n> downstream'],['9. Morning\n10. ','\n11. Evening'],
    ['- A\n  - ','\n- B'],['- [x] morning\n  ','\n- sunset'],['> - [ ] ',''],
    ['1. bank\n'.repeat(150)+'1. ','\n1. Brook']
  ]){
    const a=before.length,b=a+5,text=before+'pears'+after;
    for(const left of [true,false]){
      await open(text,left?b:a);
      await select(left);
      const expected=[a,b,left?'backward':'forward',true];
      assert.deepEqual(await range(),expected,before.slice(-28));
      await k.insertText('梨');
      assert.equal(await p.evaluate(()=>serialized()),before+'梨'+after);
      await k.press('Meta+z');
      assert.deepEqual(await range(),expected);
      assert.equal(await p.evaluate(()=>serialized()),text);
      await select(!left);
      assert.deepEqual((await range()).slice(0,2),left?[b,b]:[a,a]);
    }
  }
  for(const label of ['湖🌊 **墨**','[pears](https://example.org/pears)','\\(x^2\\) apples','🌱 e\u0301 终点']){
    const prefix='- [x] ',text=prefix+label;
    for(const left of [true,false]){
      await open(text,left?text.length:prefix.length);
      await select(left);
      assert.deepEqual(await range(),[prefix.length,text.length,left?'backward':'forward',true],label);
      await k.insertText('水');assert.equal(await p.evaluate(()=>serialized()),prefix+'水');
      await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),text);
    }
  }
  // Use actual painted glyph rectangles, including a line whose left
  // margin is set by a task control rather than a literal Markdown prefix.
  const letters='湖水光影'.repeat(45);
  for(const prefix of ['- [ ] ','> ','### ']){
    const text=prefix+letters;
    const edges=await p.evaluate(({text,letters})=>{
      loadFile({name:'Wrap.md',text});
      const root=paper.querySelector('li,p,h3'),it=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
      let node;
      while((node=it.nextNode()))if(node.data.includes(letters))break;
      const at=node.data.indexOf(letters),range=document.createRange(),rows=[];
      for(let i=0;i<letters.length;i++){
        range.setStart(node,at+i);range.setEnd(node,at+i+1);
        const top=Math.round(range.getBoundingClientRect().top);
        if(rows.at(-1)?.top!==top)rows.push({top,from:i});
      }
      return rows.map(r=>text.indexOf(letters)+r.from);
    },{text,letters});
    assert.ok(edges.length>3);
    const start=edges[1],end=edges[2],middle=start+Math.floor((end-start)/2);
    await p.evaluate(i=>draw(i),middle);await select(true);
    assert.deepEqual(await range(),[start,middle,'backward',true],prefix);
    await p.evaluate(i=>draw(i),middle);await select(false);
    assert.deepEqual(await range(),[middle,end,'forward',true],prefix);
    assert.equal(await p.evaluate(()=>serialized()),text);
  }
},{width:470,height:760});
console.log('Command Shift arrows select a visible Mac line without its task, quote or heading marker');
