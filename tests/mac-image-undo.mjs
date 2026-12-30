import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {illustrations} from './helpers/mac-illustrations.mjs';

await test(async(p,k,f,q)=>{
  const {selected,load,expect,undo}=await illustrations(p,k,f,q);
  const token='![W🌙ater](./water.png "River")',tex='x^2';
  const row='🌊 '+token+' and $'+tex+'$。';
  const updated=body=>row.replace('W🌙ater',body);
  for(const mode of ['short','dense','paged']){
    const paged=mode==='paged';
    const trail=mode==='short'?'':'Morning\n\n'.repeat(3500);
    const bytes=line=>'\ufeff'+line+'\r\n\r\n'+trail;
    await load(bytes(row));
    if(paged){
      await p.evaluate(text=>rillNative({type:'opened',name:'Tides.md',documentId:51,
        large:true,liveSave:true,liveUndo:true,size:65536*41,page:0,offset:0,next:65536,text}),bytes(row));
    }
    const verify=async line=>{
      await p.waitForFunction(()=>!flow.reading&&!pageBusy&&!!active?.field);
      if(paged){
        assert.deepEqual(await p.evaluate(()=>[pageEdits.get(0)?.text,dirty]),
          [line===row?undefined:bytes(line),line!==row]);
      }else await expect(bytes(line),line!==row);
    };
    for(const math of [false,true]){
      await k.press('Escape');
      await q(math?'#paper msup':'#paper img').first().click();
      const label=math?tex:'W🌙ater',at=row.indexOf(label);
      await selected(at,label);
      const word=math?'xyz':'Water';
      await k.type(word);
      const changed=row.replace(label,word);
      await verify(changed);
      await k.press('Meta+z');await verify(row);await selected(at,label);
      await k.press('Meta+Shift+z');await verify(changed);await selected(at+word.length,'');
      await k.press('Meta+z');await verify(row);await selected(at,label);
    }
  }
  await load(row);await q('#paper img').click();
  await k.type('Ra');await k.press('ArrowLeft');await k.press('ArrowRight');await k.type('in');
  await expect(updated('Rain'),true);
  await k.press('Meta+z');await expect(updated('Ra'),true);
  await undo(row);
  await k.insertText('T');await k.type('ide');
  await k.press('Meta+z');await expect(updated('T'),true);
  await undo(row);
  await k.type('Su');await k.press('Meta+s');await k.type('n');
  await k.press('Meta+z');
  assert.equal(await p.evaluate(()=>serialized()),updated('Su'));
});
console.log('One Mac undo restores the full source selection after typing over a label or formula. Saves, movement and non-key input split groups');
