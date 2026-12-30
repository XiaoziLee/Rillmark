import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macAway} from './helpers/mac-away.mjs';

await test(async(p,k,f,q)=>{
  const {point,place,away,changed,undo}=await macAway(p,k,q);
  const scroll=top=>p.evaluate(top=>{scrollPane.scrollTop=top},top);
  const settle=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const position=()=>p.evaluate(()=>Math.round(active.node.getBoundingClientRect().top-scrollPane.getBoundingClientRect().top));
  const back=async top=>{
    await scroll(top);
    await p.waitForFunction(()=>!flow.reading&&!flow.parkedField&&active?.field===owner&&
      document.activeElement===owner&&flow.store.pieces[0].page===0);
    await settle();
  };
  for(const [word,offset,length,backward] of [
    ['Blue',0,4,true],['Heading',2,3,false],['River',1,0,false],
    ['North shore',2,6,true],['Bright waters',7,6,false]
  ]){
    const start=point(word,offset,0),end=point(word,offset+length,0);
    await place(start,end,backward);
    if(length)await f.evaluate((field,dir)=>field.setSelectionRange(field.selectionStart,field.selectionEnd,dir),
      backward?'backward':'forward');
    await scroll(43);await settle();
    const y=await position();
    for(const top of [32,0]){
      await away();
      // First return to the same byte window, still well below the
      // selected paragraph. Then scroll to an exact measured position.
      await scroll(3600);
      await p.waitForFunction(()=>!flow.reading&&flow.store.pieces[0].page===0);
      await settle();
      assert.ok(await p.evaluate(()=>flow.parkedField===owner&&!active));
      await back(top);
      assert.ok(Math.abs(await position()-(y+43-top))<=2,word);
      assert.deepEqual(await p.evaluate(()=>[flow.cursor(),flow.cursor(true),owner.selectionStart===owner.selectionEnd?'none':owner.selectionDirection,
        dirty,pageEdits.size,paper.querySelectorAll('textarea').length]),[start,end,
        backward?'backward':length?'forward':'none',false,0,1]);
      const selected=q('.editing .mac-text-selection');
      if(await q('.editing .inline-sheet').count()){
        if(length)assert.equal((await selected.allTextContents()).join(''),word.slice(offset,offset+length));
        else assert.equal(await q('.editing .inline-caret').count(),1);
      }
    }
    await k.insertText('雾🌱');
    await changed(word,word.slice(0,offset)+'雾🌱'+word.slice(offset+length),0);await undo();
  }
  // A visually identical line on a different page is still a reader.
  await place(point('Blue'),point('Blue',4),true);
  await away(false);await settle();
  assert.equal(await q('.flow-run:not(.parked-field) .editing').count(),0);
  await q('.flow-run:not(.parked-field) blockquote').first().click();
  await p.waitForFunction(()=>!!active?.field&&document.activeElement!==owner);
  await k.insertText('雾');
  assert.deepEqual(await p.evaluate(()=>[!!flow.parkedField,...pageEdits.keys()]),[false,0]);
},{width:830,height:760});
console.log('Scrolling back repaints the Mac source selection on its own paragraph, with no jump to its lookalike');
