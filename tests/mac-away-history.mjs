import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macAway} from './helpers/mac-away.mjs';

await test(async(p,k,f,q)=>{
  const {place,point,away,visible,changed,undo}=await macAway(p,k,q);
  async function delay(action){
    // No timer or animation frame between history and the next insertion.
    // Only release pending reads after the new text has been verified.
    await p.evaluate(()=>{
      const store=flow.store,read=store.fetch;
      const pending=new Promise(resolve=>window.release=()=>{store.fetch=read;resolve()});
      store.fetch=async(...args)=>{await pending;return read(...args)};
    });
    try{await action()}
    finally{await p.evaluate(()=>release())}
    await visible();
  }
  await place(point('Blue'),point('Blue',4),true);
  await k.insertText('Lake');await away();
  await delay(async()=>{
    await k.press('Meta+z');
    await k.insertText('新');
    await changed('Blue','新');
  });
  await undo();
  assert.equal(await f.evaluate(el=>el.selectionDirection),'backward');
  await away(false);
  await delay(async()=>{
    await p.evaluate(()=>rillNative({type:'menu',command:'redo'}));
    await k.insertText('🌱');
    await changed('Blue','新🌱');
  });
  await k.press('Meta+z');await changed('Blue','新');await undo();
},{width:830,height:760});
console.log('The first insertion after an offscreen undo or redo reaches its restored caret before disk reads resume');
