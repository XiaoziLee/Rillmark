import {test} from './browser.mjs';
import {illustrations} from './helpers/mac-illustrations.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const {load,expect,undo}=await illustrations(p,k,f,q);
  const plain='![River🌳](./water.png "Sky")',ref='![River🌳][lake]';
  const html='<img src="./water.png" alt="River🌳" width="60">';
  const tail='\r\n\r\n[lake]: ./water.png "Sky"\r\n';
  for(const [prefix,token] of [['',plain],['### ',ref],['> ',html],['- [x] ',plain]])
    for(const left of [false,true]){
      const lead=prefix+'溪流 '+plain+' 🌙 ';
      const text=lead+token+' 溪岸'+tail,a=lead.length,b=a+token.length;
      await load(text);
      await p.evaluate(at=>draw(at),left?b:a);
      const step=back=>k.press(back?'Shift+ArrowLeft':'Shift+ArrowRight');
      const check=async()=>{
        assert.deepEqual(await p.evaluate(()=>{
          const f=active.field;
          return [active.start+f.selectionStart,active.start+f.selectionEnd,f.selectionDirection,
            !!paper.querySelector('.mac-picture-source'),
            [...paper.querySelectorAll('.inline-typeset-image')].map(n=>n.classList.contains('mac-text-selection'))];
        }),[a,b,left?'backward':'forward',token===html,[false,token!==html]]);
        await expect(text);
      };
      await step(left);await check();
      await step(!left);await expect(text);
      const origin=left?b:a;
      assert.deepEqual(await f.evaluate(f=>[f.selectionStart,f.selectionEnd]),[origin,origin]);
      await step(left);await check();
      if(left)await k.insertText('舟');else await k.press('Backspace');
      await expect(lead+(left?'舟':'')+' 溪岸'+tail,true);
      await undo(text);await check();
    }
  // Editing a visible label, or the same spelling inside code, still
  // uses ordinary grapheme selection rather than deleting the picture.
  await load('East '+plain+' west');
  await p.evaluate(()=>draw(8));
  await k.press('Shift+ArrowRight');
  assert.equal(await f.evaluate(f=>f.value.slice(f.selectionStart,f.selectionEnd)),'i');
  await load('East `'+plain+'` west');
  await p.evaluate(()=>draw(6));
  await k.press('Shift+ArrowRight');
  assert.equal(await f.evaluate(f=>f.value.slice(f.selectionStart,f.selectionEnd)),'!');
},{width:960,height:780});
