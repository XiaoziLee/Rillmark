import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const label of ['','### ','> ','- [x] '])for(const back of [false,true]){
    const prefix='\ufeff'+'溪流\r\n\r\n'.repeat(31)+'### **Banks** 🌙';
    const gap='\r\n\n'+label,rest='Downstream *again*\r\n\r\n'+'河面 🌿\r\n\r\n'.repeat(3600);
    const text=prefix+gap+rest,a=prefix.slice(1).replaceAll('\r\n','\n').length,b=a+label.length+2;
    const anchor=back?b:a;
    const cut=await p.evaluate(({text,anchor})=>{
      loadFile({name:'Sections.md',text});draw(anchor);
      const {ranges}=call({op:'streamRanges',text:state.text,first:true,last:true,limit:4096});
      return [state.dense,ranges[0].end,ranges[1].start];
    },{text,anchor});
    assert.deepEqual(cut,[true,a+2,a+2]);
    const check=async()=>assert.deepEqual(await f.evaluate(el=>[active.start+el.selectionStart,
      active.start+el.selectionEnd,el.selectionDirection,el.value.slice(el.selectionStart,el.selectionEnd),
      !!active.node.querySelector('.inline-sheet h3 strong'),!!active.node.querySelector('.inline-sheet em'),
      document.activeElement===el]),[a,b,back?'backward':'forward','\n\n'+label,true,true,true],JSON.stringify({label,back,cut}));
    await k.press(back?'Shift+ArrowLeft':'Shift+ArrowRight');await check();
    await k.press(back?'Backspace':'Delete');
    const equal=expected=>p.evaluate(s=>serialized()===s,expected);
    assert.ok(await equal(prefix+rest),'erase only the selected gap, preserving BOM and unrelated endings');
    await k.press('Meta+z');await check();
    assert.ok(await equal(text));
    await k.press('Meta+Shift+z');assert.ok(await equal(prefix+rest));
  }
},{width:810,height:710});
console.log('A visible Mac selection at an exact virtual paragraph cut preserves both fields and mixed disk endings');
