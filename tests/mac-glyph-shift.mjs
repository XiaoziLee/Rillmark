import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,pos)=>p.evaluate(({text,pos})=>{
    state.inline=true;syntaxFeatures.smart=syntaxFeatures.emoji=true;
    loadFile({name:'Symbols.md',text});draw(pos);
  },{text,pos});
  const select=left=>k.press(left?'Shift+ArrowLeft':'Shift+ArrowRight');
  const span=()=>f.evaluate(el=>[active.start+el.selectionStart,active.start+el.selectionEnd,
    el.value.slice(el.selectionStart,el.selectionEnd),el.selectionStart===el.selectionEnd?'':el.selectionDirection,
    !!active.node.querySelector('.mac-text-selection'),dirty]);
  const expr='\\(x_i^2+y_i^2\\)';
  for(const [prefix,token] of [
    ['',expr],['### ','$\\frac{1}{x}$'],['> ',expr],['- [x] ',expr],
    ['','&#x1F30A;'],['> ','&amp;'],['','\\*'],['',':woman_technologist:'],['','...']
  ]){
    const line=prefix+'🌊 '+token+' 甲 '+token+' 乙',doc='\ufeff'+line+'\r\n\r\nTail\n';
    const a=line.lastIndexOf(token),b=a+token.length;
    for(const back of [false,true]){
      const at=back?b:a,wanted=[a,b,token,back?'backward':'forward',true,false];
      await open(doc,at);
      await select(back);assert.deepEqual(await span(),wanted);
      await select(!back);assert.deepEqual(await span(),[at,at,'','',false,false]);
      await select(back);
      if(back)await k.press('Backspace');else await k.insertText('岸');
      const exact=s=>p.evaluate(s=>serialized()===s,s);
      assert.ok(await exact(doc.slice(0,a+1)+(back?'':'岸')+doc.slice(b+1)));
      await k.press('Meta+z');assert.ok(await exact(doc));assert.deepEqual(await span(),wanted);
    }
  }
  // Exposed TeX and inline code remain editable one character at a time.
  for(const [text,at] of [['甲 '+expr+' 乙',4],['甲 `'+expr+'` 乙',3]]){
    await open(text,at);await select(false);
    assert.equal((await span())[2],text[at]);
  }
});
console.log('Shift arrows select a complete rendered equation, escape, entity or emoji while exposed source remains editable');
