import {test} from './browser.mjs';
import assert from 'node:assert/strict';

for(const large of [false,true])await test(async(p,k,f,q)=>{
  for(const fallback of [false,true]){
    if(fallback)await p.evaluate(()=>Object.defineProperty(Intl,'Segmenter',{value:undefined}));
    for(const token of ['👨‍👩‍👧‍👦','e\u0301','👨🏽‍💻','🇨🇳']){
      // The base character ends exactly at the 64 KiB byte boundary.
      const base=[...token][0],lead=large?'x'.repeat(65536-Buffer.byteLength(base)):'前 ';
      const at=lead.length;
      await p.evaluate(async({lead,token,large,base})=>{
        const text=lead+token+' 结尾\r\n\r\n';
        if(large){
          await webPage(new File([text,'x'.repeat(2300000)],'长稿.md'),0,true);
          await flow.jump({page:1,offset:token.length-base.length});
        }else{
          loadFile({name:'普通.md',text});
          draw(lead.length+token.length);
        }
      },{lead,token,large,base});
      const verify=async value=>{
        assert.ok(await p.evaluate(({at,value})=>state.text.slice(at).startsWith(value+' 结尾\n\n'),{at,value}));
      };
      await verify(token);
      await k.press('Backspace');await verify('');
      await k.press('Control+z');await verify(token);
      assert.ok(await p.evaluate(()=>!dirty));
      await p.evaluate(pos=>draw(pos),at);
      await k.press('Delete');await verify('');
      await k.press('Control+z');await verify(token);
      await k.press('Control+y');await verify('');
      await k.press('Control+z');await verify(token);
      assert.ok(await p.evaluate(()=>!dirty&&pageEdits.size===0));
    }
  }
});
console.log('family, decomposed accent, skin tone and flags delete together in either direction across 64 KiB');
