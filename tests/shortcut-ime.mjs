import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await f.fill('未保存正文');
  await q('#view').click();await q('#shortcuts').click();
  const box=q('#shortcuts-panel'),pane=q('#shortcut-profile');
  const button=name=>box.getByRole('button',{name,exact:true});
  await button('键位 JSON…').click();
  const field=pane.locator('textarea');
  await field.fill('[["bold","F6"]]');
  const confirm=options=>field.evaluate((el,props)=>{
    const e=new KeyboardEvent('keydown',{key:'Enter',code:'Enter',ctrlKey:true,
      bubbles:true,cancelable:true,...props});
    el.dispatchEvent(e);
    return [el.isConnected,e.defaultPrevented];
  },options);
  for(const props of [{isComposing:true},{keyCode:229},{key:'Process'}])
    assert.deepEqual(await confirm(props),[true,false]);
  await p.evaluate(()=>{
    const read=File.prototype.arrayBuffer;
    File.prototype.arrayBuffer=function(){
      return new Promise(resolve=>window.profileRead=async()=>resolve(await read.call(this)));
    };
  });
  const pick=p.waitForEvent('filechooser');
  await button('打开文件…').click();
  await (await pick).setFiles({name:'late.json',mimeType:'application/json',buffer:Buffer.from('[]')});
  await p.waitForFunction(()=>!!window.profileRead);
  await field.dispatchEvent('compositionstart',{data:'p'});
  await p.evaluate(()=>profileRead());
  assert.equal(await field.inputValue(),'[["bold","F6"]]');
  await box.evaluate(el=>el.dispatchEvent(new Event('cancel',{cancelable:true})));
  assert.ok(await pane.isVisible());
  assert.deepEqual(await confirm({}),[true,false]);
  await field.dispatchEvent('compositionend',{data:''});
  assert.deepEqual(await confirm({}),[false,true]);
  assert.match(await box.locator('input').inputValue(),/F6/);
  await button('取消').click();
  assert.equal(await f.inputValue(),'未保存正文');
  assert.equal(await p.evaluate(()=>localStorage.getItem('rillmark.shortcuts.v1')),null);
});
console.log('A candidate confirmation never loads the JSON shortcut draft');
