import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=async(text,a,b,direction)=>p.evaluate(({text,a,b,direction})=>{
    loadFile({name:'改词.md',text});draw(a,b);
    const field=window.originalField=active.field;
    field.setSelectionRange(a,b,direction);styleField();
  },{text,a,b,direction});
  const marked=q('.mac-marked-text'),highlight=q('.inline-sheet .mac-text-selection');
  const check=async(text,dirty=false)=>assert.deepEqual(await p.evaluate(()=>[
    serialized(),dirty,active.field===originalField,document.activeElement===originalField
  ]),[text,dirty,true,true]);
  const update=(text,a,b,data)=>f.evaluate((el,{text,a,b,data})=>{
    el.dispatchEvent(new CompositionEvent('compositionupdate',{bubbles:true,data}));
    el.value=text.slice(0,a)+data+text.slice(b);
    el.setSelectionRange(a+data.length,a+data.length);
    el.dispatchEvent(new InputEvent('input',{bubbles:true,data,isComposing:true,inputType:'insertCompositionText'}));
    document.dispatchEvent(new Event('selectionchange'));
    return new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))));
  },{text,a,b,data});
  for(const [prefix,selector,direction] of [['','strong','forward'],['### ','h3 strong','backward'],
    ['> ','blockquote strong','forward'],['- [x] ','li strong','backward']]){
    const text=prefix+'🌜 **original gray** 和 *after*，保留 `pixel`。';
    const a=text.indexOf('original'),b=a+8;
    await open(text,a,b,direction);
    const parent=q('.inline-sheet '+selector);
    const y=(await parent.boundingBox()).y;
    for(const cancel of [true,false]){
      assert.equal(await highlight.textContent(),'original');
      await f.dispatchEvent('compositionstart');
      for(const data of ['c','chu','chushi']){
        await update(text,a,b,data);
        assert.equal(await marked.count(),1);
        assert.equal(await marked.textContent(),data);
        assert.equal(await parent.textContent(),data+' gray');
        assert.equal(await q('.inline-sheet em').textContent(),'after');
        assert.equal(await q('.inline-sheet code').textContent(),'pixel');
        assert.ok(Math.abs((await parent.boundingBox()).y-y)<1);
        await check(text);
      }
      if(cancel){
        await f.evaluate((el,{text,a,b,direction})=>{
          el.value=text;el.setSelectionRange(a,b,direction);
        },{text,a,b,direction});
      }else await update(text,a,b,'初始');
      await f.dispatchEvent('compositionend');
      assert.equal(await marked.count(),0);
      if(cancel){
        await check(text);
      }else{
        assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text.replace('original','初始'),true]);
        await k.press('Meta+z');
        assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
      }
      assert.equal(await highlight.textContent(),'original');
      assert.deepEqual(await f.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]),[a,b,direction]);
    }
  }
  // Test actual engine composition as well as the DOM sequences above.
  // Only Chromium exposes imeSetComposition through the test driver.
  if(p.context().browser().browserType().name()==='chromium'){
    const text='### **original gray** 和 *after*',a=text.indexOf('original'),b=a+8;
    await open(text,a,b,'backward');
    const client=await p.context().newCDPSession(p);
    for(const data of ['c','chu','chushi']){
      await client.send('Input.imeSetComposition',{text:data,selectionStart:data.length,selectionEnd:data.length});
      assert.equal(await marked.count(),1);
      assert.equal(await q('.inline-sheet h3 strong').textContent(),data+' gray');
      await check(text);
    }
    await client.send('Input.insertText',{text:'初始'});
    assert.equal(await p.evaluate(()=>serialized()),text.replace('original','初始'));
    await k.press('Meta+z');
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
    assert.equal(await highlight.textContent(),'original');
    await client.detach();
  }
  // Mixed Markdown spans must not be projected as a single replacement.
  const mixed='> **甲乙** *丙丁*',a=mixed.indexOf('乙'),b=mixed.indexOf('丁');
  await open(mixed,a,b,'forward');
  await f.dispatchEvent('compositionstart');await update(mixed,a,b,'新');
  assert.equal(await marked.count(),0);await f.dispatchEvent('compositionend');
  assert.equal(await p.evaluate(()=>serialized()),mixed.slice(0,a)+'新'+mixed.slice(b));
  await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),mixed);
});
console.log('Mac selected-word composition preserves styled neighbors, cancellation and directed single-step undo');
