import {test} from './browser.mjs';
import assert from 'node:assert/strict';

async function mac(p){
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await p.waitForSelector('body[data-ready]');
}
await test(async(p,k,f,q)=>{
  const defaults=()=>p.evaluate(()=>[pairSettings.bracket,pairSettings.quote,pairSettings.markup]);
  const reload=async()=>{await p.reload();await p.waitForSelector('body[data-ready]')};
  assert.deepEqual(await defaults(),[false,false,false]);
  await p.addInitScript(()=>{window.ipc={postMessage(){}}});
  await reload();assert.deepEqual(await defaults(),[false,false,false]);
  await mac(p);assert.deepEqual(await defaults(),[true,true,false]);
  assert.equal(await p.evaluate(()=>localStorage.getItem('rillmark.pair.bracket')),null);
  const settings=async()=>{
    await k.press('Meta+,');await q('#preferences input').first().fill('输入配对');
  };
  await settings();
  for(const kind of ['bracket','quote','markup']){
    const button=q('#pair-'+kind);
    assert.equal(await button.getAttribute('aria-pressed'),String(kind!=='markup'));
    await button.click();
  }
  await q('#pref-done').click();
  await reload();assert.deepEqual(await defaults(),[false,false,true]);
  await f.focus();await k.type('("');
  assert.equal(await f.inputValue(),'("');
  await f.evaluate(el=>el.select());await k.type('*');
  assert.equal(await f.inputValue(),'*("*');
  await p.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw Error('unavailable')}}));
  await reload();assert.deepEqual(await defaults(),[true,true,false]);
});

await test(async(p,k,f)=>{
  await mac(p);
  const open=text=>p.evaluate(text=>{
    rillNative({type:'opened',text,documentId:21,name:'标点.md'});
    draw(state.text.length);
  },text);
  const check=async(value,a=value.length,b=a,direction)=>{
    const [text,source,left,right,dir]=await f.evaluate(el=>[el.value,state.text,el.selectionStart,el.selectionEnd,el.selectionDirection]);
    assert.deepEqual([text,source,left,right],[value,value,a,b]);
    if(direction)assert.equal(dir,direction);
  };
  await open('');await k.type('(');await check('()',1);
  await k.type('["Hello"]');await check('(["Hello"])',10);
  await k.type(')');await check('(["Hello"])');
  await k.type('(');await k.press('Backspace');await check('(["Hello"])');
  await k.press('Meta+z');await check('(["Hello"])()',12);
  await k.press('Meta+Shift+z');await check('(["Hello"])');
  await open('');await k.type("don't it's Alan's");await check("don't it's Alan's");
  await open('');await k.type('"say \\"hi\\""');await check('"say \\"hi\\""');
  await open('');await k.type('\\(');await check('\\(');
  await open('()');await f.evaluate(el=>el.setSelectionRange(1,1));
  await k.type(')');await check('())',2);
  await open('');await k.type('(');await f.fill('尾)');
  await f.evaluate(el=>el.setSelectionRange(1,1));await k.type(')');await check('尾))',2);
  await open('');await k.type('(');await k.insertText('a(');
  await k.press('Backspace');await check('(a)',2);
  await open('');await k.insertText('【');await check('【】',1);
  await k.insertText('“');await check('【“”】',2);
  await k.insertText('中文');await k.insertText('”');await k.insertText('】');await check('【“中文”】');
  await open('题目');await f.evaluate(el=>el.select());await k.type('*');await check('*');
});

await test(async(p,k,f)=>{
  await mac(p);
  const source='\ufeff前文\r\n\n甲🪐乙\r\n';
  const inspect=async(text,a,b,dir)=>{
    const actual=await f.evaluate(el=>[serialized(),el.selectionStart,el.selectionEnd,el.selectionDirection]);
    assert.deepEqual(actual,[text,a,b,dir]);
  };
  for(const dir of ['forward','backward']){
    await p.evaluate(({text,dir})=>{
      rillNative({type:'opened',text,documentId:23,name:'选区.md'});
      draw(state.text.indexOf('🪐'));active.field.setSelectionRange(1,3,dir);
    },{text:source,dir});
    const outer=source.replace('🪐','(🪐)'),inner=outer.replace('🪐','"🪐"');
    await k.type('(');await inspect(outer,2,4,dir);
    await k.type('"');await inspect(inner,3,5,dir);
    await k.press('Meta+z');await inspect(outer,2,4,dir);
    await k.press('Meta+z');await inspect(source,1,3,dir);
    await k.press('Meta+Shift+z');await inspect(outer,2,4,dir);
    await k.press('Meta+Shift+z');await inspect(inner,3,5,dir);
  }
});

await test(async(p,k,f,q)=>{
  await mac(p);await f.focus();
  const candidate=await f.evaluate(el=>{
    el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    const event=new InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertText',data:'【',isComposing:true});
    const accepted=el.dispatchEvent(event);
    el.setRangeText('【选词】',0,0,'end');
    el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertCompositionText',data:'【选词】',isComposing:true}));
    const original=state.text;
    el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'【选词】'}));
    return [accepted,original,state.text];
  });
  assert.deepEqual(candidate,[true,'','【选词】']);
  await k.press('Meta+z');assert.equal(await f.inputValue(),'');
  await f.evaluate(el=>{
    const proposal=new InputEvent('beforeinput',{bubbles:true,inputType:'insertText',data:'('});
    el.dispatchEvent(proposal);
  });
  assert.equal(await f.inputValue(),'');
  await k.type('$$');await k.press('Enter');
  const tex="f(x)'=\\frac{1}{2}";
  await k.type(tex);
  assert.equal(await f.inputValue(),'$$\n'+tex+'\n$$');
  assert.equal(await q('.equation-preview mfrac').count(),1);
  await k.press('Meta+Enter');await k.type("$f(x)'$");await k.press('Escape');
  assert.equal(await q('p math').count(),1);
  assert.ok(await p.evaluate(()=>state.text.endsWith("$f(x)'$")));
});
console.log('Mac pairing defaults, nested punctuation, manual closers, IME, math and bidirectional undo OK');
