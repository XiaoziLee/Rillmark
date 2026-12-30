import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const source=()=>p.evaluate(()=>serialized());
  const range=async(a,b=a,live=a!==b)=>{
    const [lo,hi,dir,marked,focus]=await f.evaluate(el=>[active.start+el.selectionStart,
      active.start+el.selectionEnd,el.selectionDirection,
      !!active.node.querySelector('.inline-sheet .mac-text-selection'),document.activeElement===el]);
    assert.deepEqual([lo,hi],[Math.min(a,b),Math.max(a,b)]);
    if(a!==b)assert.equal(dir,b<a?'backward':'forward');
    assert.equal(marked,live);
    assert.ok(focus);
  };
  const start=(text,pos)=>p.evaluate(({text,pos})=>{loadFile({name:'Manuscript.md',text});draw(pos)},{text,pos});
  for(const [first,second,gap='\n\n'] of [
    ['',''],['### ',''],['','### '],['### ','> ','\n'],['> ','- [x] '],
    ['- [ ] ',''],['','9. '],['> > ','## '],['- [x] ','> ### '],['### ','### ']
  ]){
    const left='Preface\n\n'+first+'**Up** 🌊',right='下游 *there*\n\nEpilogue';
    const text=left+gap+second+right;
    const a=left.length,b=a+gap.length+second.length;
    for(const back of [false,true]){
      const [anchor,focus,next,prev]=back?[b,a,'Left','Right']:[a,b,'Right','Left'];
      await start(text,anchor);
      await k.press('Shift+Arrow'+next);await range(anchor,focus);
      assert.deepEqual(await p.evaluate(()=>[...active.node.querySelectorAll('.inline-sheet strong,.inline-sheet em')].map(n=>n.textContent)),
        ['Up','there'],text);
      assert.equal(await source(),text);
      await k.press('Shift+Arrow'+next);await range(anchor,focus+(back?-2:1));
      await k.press('Shift+Arrow'+prev);await range(anchor,focus);
      await k.press('Shift+Arrow'+prev);await range(anchor);
      await k.press('Shift+Arrow'+next);await range(anchor,focus);
      if(back)await k.press('Backspace');else await k.insertText('和');
      const joined=left+(back?'':'和')+right;
      await range(a+(back?0:1));assert.equal(await source(),joined);
      assert.ok(await q('.inline-sheet strong').count());
      await k.press('Meta+z');await range(anchor,focus);
      assert.equal(await source(),text);
      await k.press('Meta+Shift+z');assert.equal(await source(),joined);
    }
  }
  const text='### A\n\nB\n\n> C\n\n- [x] D\n\nLast';
  const stops=['A','B','C','D','Last'].flatMap(word=>[text.indexOf(word),text.indexOf(word)+word.length]);
  const anchor=stops[1];
  await start(text,anchor);
  for(let i=2;i<stops.length-1;i++){await k.press('Shift+ArrowRight');await range(anchor,stops[i])}
  assert.equal(await q('.inline-sheet input:checked').count(),1);
  for(let i=stops.length-3;i>=1;i--){await k.press('Shift+ArrowLeft');await range(anchor,stops[i])}
  assert.equal(await source(),text);
  await k.press('Shift+ArrowRight');await k.press('ArrowRight');await range(stops[2]);
  await k.insertText('水');assert.equal(await source(),text.replace('B','水B'));
},{width:810,height:760});
console.log('Mac Shift arrows join and restore formatted paragraphs without exposing headings, list markers or quote syntax');
