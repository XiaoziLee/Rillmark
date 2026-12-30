import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macAway} from './helpers/mac-away.mjs';

await test(async(p,k,f,q)=>{
  const {point,place,away,changed,undo,visible,focused}=await macAway(p,k,q);
  const emoji='👩🏽‍💻',word='Mist '+emoji+'e\u0301';
  await place(point(word,5+emoji.length));await away();
  // A read already under way may finish after the edit. Release it
  // deliberately after Backspace so the check doesn't depend on disk speed.
  await p.evaluate(()=>{
    const store=flow.store,read=store.fetch;
    const gate=new Promise(done=>window.resumeRead=done);
    store.fetch=async(...args)=>{
      store.fetch=read;
      window.started=true;
      await gate;return read(...args);
    };
    scrollPane.scrollTop=0;
  });
  await p.waitForFunction(()=>window.started&&flow.reading);
  await k.press('Backspace');
  await p.evaluate(()=>{resumeRead();return new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
  await visible();await changed(emoji,'');
  assert.deepEqual(await p.evaluate(()=>flow.cursor()),point(word,5));
  await away(false);await undo();
  assert.deepEqual(await p.evaluate(()=>flow.cursor()),point(word,5+emoji.length));
  await away();await k.press('Meta+Shift+z');await focused();await changed(emoji,'');
  await undo();
  await away(false);await k.press('Delete');await changed('e\u0301','');await undo();

  // A platform command can reach the app without any keydown.
  await place(point('Blue'),point('Blue',4),true);await away(false);
  await p.evaluate(()=>rillNative({type:'menu',command:'bold'}));
  await visible();await changed('Blue','**Blue**');await undo();
  await away();await k.press('Meta+i');await changed('Blue','*Blue*');await undo();
  await place(point('quiet lake',10));await away();await k.press('Enter');
  await changed('quiet lake','quiet lake\r\n>\r\n> ');await undo();

  await place(point('Mist',2));
  await k.press('Meta+/');await focused();
  await away(false);await k.insertText('#');await visible();
  assert.ok(await p.evaluate(()=>state.raw&&active.field.id==='raw'));
  await changed('Mist','Mi#st');await undo();
},{width:830,height:760});
console.log('Offscreen Backspace, forward delete, undo, formatting, Enter and source edits use the original field even across a racing scroll');
