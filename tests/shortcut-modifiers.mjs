import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const box=q('#shortcuts-panel'),input=box.locator('input');
  const dispatch=(target,options)=>target.evaluate((el,opts)=>{
    const event=new KeyboardEvent('keydown',{key:'b',code:'KeyB',ctrlKey:true,altKey:true,
      bubbles:true,cancelable:true,...opts});
    if(opts.altGraph)Object.defineProperty(event,'getModifierState',{value:key=>key==='AltGraph'});
    return el.dispatchEvent(event);
  },options);
  await f.fill('键盘文字');await f.selectText();
  assert.ok(await dispatch(f,{altGraph:true}));
  assert.equal(await f.inputValue(),'键盘文字');
  assert.ok(await dispatch(f,{key:'/',code:'Digit7',altGraph:true}));
  assert.equal(await p.evaluate(()=>state.raw),false);
  await q('#view').click();await q('#shortcuts').click();
  const original=await input.inputValue();
  const events=[{key:'Dead',code:'KeyE'},{key:'Process'},{key:'Compose'},{key:'AltGraph'},
    {altGraph:true},{isComposing:true},{keyCode:229}];
  for(const options of events){
    assert.ok(await dispatch(input,options));
    assert.equal(await input.inputValue(),original);
    assert.ok(await box.getByText('保存',{exact:true}).isEnabled());
  }
  assert.equal(await dispatch(input,{key:'b'}),false);
  await box.getByText('保存',{exact:true}).click();
  await f.focus();await f.selectText();
  for(const options of events){
    assert.ok(await dispatch(f,{...options,code:'KeyB'}));
    assert.equal(await f.inputValue(),'键盘文字');
  }
  assert.equal(await dispatch(f,{key:'β'}),false);
  assert.equal(await f.inputValue(),'**键盘文字**');
});
console.log('AltGraph, dead keys and candidate processing bypass default and recorded editor shortcuts');
