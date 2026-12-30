import {test} from './browser.mjs';
import {startPreedit} from './helpers/preedit.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.requests=[];
    window.ipc={postMessage:raw=>requests.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const ime=await startPreedit(p);
  const left='\ufeff先前\r\n\r\n### 水面🌙',gap='\n\r\n- [x] ',right='阳光 **闪耀**\r\n';
  const a=left.slice(1).replaceAll('\r\n','\n').length,b=a+8;
  for(const dense of [false,true])for(const back of [false,true]){
    const text=left+gap+right+(dense?'\r\n下一节\r\n'.repeat(3500):'');
    await p.evaluate(({text,at})=>{
      requests.length=0;loadFile({name:'试写.md',text});draw(at);
    },{text,at:back?b:a});
    await k.press(back?'Shift+ArrowLeft':'Shift+ArrowRight');
    const selected=async()=>{
      assert.ok(await p.evaluate(text=>!composing&&!dirty&&serialized()===text,text));
      assert.deepEqual(await f.evaluate(el=>[active.start+el.selectionStart,active.start+el.selectionEnd,
        el.selectionDirection,document.activeElement===el,!!active.node.querySelector('.mac-live-task:checked')]),
        [a,b,back?'backward':'forward',true,true]);
    };
    await selected();
    const original=await f.elementHandle();
    await ime.compose('s');await ime.compose('shui');
    await p.evaluate(()=>saveFile());
    assert.ok(await p.evaluate(()=>composing&&!requests.some(r=>r.op==='save')));
    await ime.compose('');
    await p.waitForFunction(()=>requests.some(r=>r.op==='save'));
    assert.ok(await p.evaluate(text=>{
      const writes=requests.filter(r=>r.op==='save');
      return writes.length===1&&writes[0].text===text;
    },text),'cancelled selection must survive a queued save, including BOM and line endings');
    await p.evaluate(()=>rillNative({type:'saved',name:'试写.md'}));
    assert.ok(await original.evaluate(el=>el===document.activeElement&&el===active.field));
    await selected();
    // A real deletion after dismissal still removes just the selection.
    await k.press('Backspace');
    assert.ok(await p.evaluate(text=>dirty&&serialized()===text,text.replace(gap,'')));
    await k.press('Meta+z');await selected();
    await k.press('Meta+Shift+z');
    assert.ok(await p.evaluate(text=>dirty&&serialized()===text,text.replace(gap,'')));
    await k.press('Meta+z');await selected();
  }
  const text='> 水🌊水 **流动**';
  await p.evaluate(text=>{
    loadFile({text,name:'改词.md'});draw(3,5);
    active.field.setSelectionRange(3,5,'backward');styleField();
  },text);
  await ime.compose('lang');await ime.compose('');
  assert.deepEqual(await f.evaluate(el=>[serialized(),el.selectionStart,el.selectionEnd,el.selectionDirection]),
    [text,3,5,'backward']);
  // Some input methods report empty end data even after changing text.
  // Only an exact deletion of the original selection may be restored.
  await f.evaluate(el=>{
    el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    el.setRangeText('河',3,5,'end');
    el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:''}));
  });
  assert.equal(await p.evaluate(()=>serialized()),text.replace('🌊','河'));
  await k.press('Meta+z');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
});
console.log('Cancelled IME replacements preserve selected text, direction, queued save bytes and subsequent undo');
