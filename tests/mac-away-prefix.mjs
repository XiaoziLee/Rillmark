import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macAway} from './helpers/mac-away.mjs';

await test(async(p,k,f,q)=>{
  const {point,place,away,changed,visible}=await macAway(p,k,q);
  for(const [word,prefix,selector] of [
    ['North shore','###','h3'],['River','>','blockquote'],
    ['South bank','- [ ]','input.mac-live-task:not(:checked)'],
    ['North shore','- [x]','input.mac-live-task:checked']
  ]){
    // The next character is still part of the old paragraph. Only the
    // space, typed from the other end of the file, should commit the prefix.
    const rendered=()=>q('.editing .mac-structured '+selector).isVisible();
    await place(point(word));await k.type(prefix);
    assert.equal(await rendered(),false);
    await away(false);await k.press('Space');await visible();
    async function check(s){
      assert.ok(await rendered(),prefix);
      assert.deepEqual(await p.evaluate(()=>[flow.cursor(),owner===document.activeElement]),
        [point(word,s.length),true]);
      await changed(word,s+word);
    }
    await check(prefix+' ');
    await away();await k.insertText('晨🌿');await visible();
    const final=prefix+' 晨🌿';
    await check(final);
    // An intervening scroll may exceed the native typing interval.
    // Verify the full series without making timing part of the contract.
    let steps=0;
    while(await p.evaluate(()=>dirty)){
      assert.ok(++steps<=prefix.length+2);
      await k.press('Meta+z');await visible();
    }
    assert.equal(await p.evaluate(()=>pageEdits.size),0);
    assert.deepEqual(await p.evaluate(()=>flow.cursor()),point(word));
    for(let i=0;i<steps;i++){
      await k.press('Meta+Shift+z');await visible();
    }
    await changed(word,final+word);
    for(let i=0;i<steps;i++){await k.press('Meta+z');await visible()}
    assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size));
  }
},{width:830,height:760});
console.log('Space completes a pending Mac heading, quote or task on the original page after scrolling in either direction');
