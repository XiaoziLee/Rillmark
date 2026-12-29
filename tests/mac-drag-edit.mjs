import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const selected=()=>f.evaluate(el=>[el===document.activeElement,el.value.slice(el.selectionStart,el.selectionEnd),el.selectionDirection]);
  async function drag(reverse,selector){
    const box=await q(selector).boundingBox();
    const x=box.x+1,y=box.y+box.height/2,w=box.width-2;
    await p.mouse.move(reverse?x+w:x,y);await p.mouse.down();
    await p.mouse.move(reverse?x:x+w,y,{steps:9});await p.mouse.up();
  }
  for(const [prefix,reverse,long] of [['',false,false],['### ',true,false],['> ',false,false],['- ',true,true]]){
    const text='前一行\n\n'+prefix+'记录 **原始灰度** 和 *调整结果*。\n\n'+'不要改动结尾。\n\n'.repeat(long?3000:1);
    await p.evaluate(({text,reverse})=>{
      loadFile({text,name:'拖选.md'});if(reverse)draw(1);
    },{text,reverse});
    if(long)assert.ok(await p.evaluate(()=>state.dense));
    await drag(reverse,'#paper strong');
    assert.ok(await p.evaluate(()=>document.activeElement===active?.field));
    const expected=[true,'原始灰度',reverse?'backward':'forward'];
    assert.deepEqual(await selected(),expected);
    assert.equal(await q('.mac-text-selection').textContent(),'原始灰度');
    await k.insertText('亮度🌙');assert.equal(await p.evaluate(()=>serialized()),text.replace('原始灰度','亮度🌙'));
    await k.press('Meta+z');assert.deepEqual(await selected(),expected);
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
    await p.evaluate(()=>rillNative({type:'menu',command:'italic'}));
    assert.equal(await p.evaluate(()=>serialized()),text.replace('原始灰度','*原始灰度*'));
    await k.press('Meta+z');assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }
  await p.evaluate(()=>{loadFile({name:'只读.md',text:'保留 **原始灰度**。'});state.readOnly=true});
  await drag(false,'#paper strong');
  assert.equal(await f.count(),0);
  assert.equal(await p.evaluate(()=>getSelection().toString()),'原始灰度');
});
console.log('Mac drag on a rendered word immediately targets typing, undo and menu actions without losing the anchor');
