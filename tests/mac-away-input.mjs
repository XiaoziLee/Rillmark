import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macAway} from './helpers/mac-away.mjs';
import {startPreedit} from './helpers/preedit.mjs';

await test(async(p,k,f,q)=>{
  const {point,place,away,changed,undo,visible}=await macAway(p,k,q);
  const verifyOwner=async()=>assert.ok(await p.evaluate(()=>owner===active.field&&owner===document.activeElement));
  await place(point('Blue',3,0));await away();
  await k.type('a');await visible();await verifyOwner();
  await changed('Blue','Bluae',0);await undo();

  // Repeated window replacement must leave a single native input target.
  const start=point('Blue'),end=point('Blue',4);
  await place(start,end,true);await away(false);await away();
  assert.equal(await f.count(),1);
  const ime=await startPreedit(p);
  await ime.compose('shui');await visible();await verifyOwner();
  assert.ok(await p.evaluate(()=>composing&&!dirty&&!pageEdits.size));
  await ime.compose('');
  const selected=async()=>assert.deepEqual(await p.evaluate(()=>[flow.cursor(),flow.cursor(true),
    active.field.selectionDirection,dirty,pageEdits.size]),[start,end,'backward',false,0]);
  await selected();
  await away();await ime.compose('qing');await ime.commit('晴');
  await visible();await changed('Blue','晴');await undo();await selected();
  await away(false);await k.insertText('水🌊');await changed('Blue','水🌊');await undo();await selected();

  // The last visible selection is no longer actionable after a new click.
  await away(false);
  await q('.flow-run p').filter({hasText:'North shore'}).first().click();
  await p.waitForFunction(()=>!!active?.field&&active.field!==owner);
  await k.insertText('X');
  assert.deepEqual(await p.evaluate(()=>[...pageEdits.keys()]),[0]);
  await undo();
  await away();
  await p.evaluate(()=>loadFile({name:'Another.md',text:'Unrelated'}));
  await k.insertText('Q');
  assert.ok(await p.evaluate(()=>!owner.isConnected&&!flow.parkedField&&!state.large&&!dirty&&state.text==='Unrelated'));
},{width:830,height:760});
console.log('Typing, native selection replacement and IME after repeated disk-window eviction preserve focus and the original document');
