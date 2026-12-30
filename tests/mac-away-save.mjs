import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macAwaySave} from './helpers/mac-away-save.mjs';
import {startPreedit} from './helpers/preedit.mjs';

for(const success of [true,false])await test(async(p,k,f,q)=>{
  const {n,point,visible,finish}=await macAwaySave(p,k,q);
  const ime=await startPreedit(p);
  await ime.compose('shui');await finish(success);
  assert.ok(await p.evaluate(()=>pageBusy&&document.activeElement.id==='mac-save-input'));
  await ime.commit('水面');await visible();
  assert.deepEqual(await p.evaluate(()=>[active.field.value,flow.cursor(),[...pageEdits.keys()],documentId]),
    ['> 水面 sky over the quiet lake',point('Blue',2),success?[n]:[0,n],success?402:401]);
  assert.ok(await p.evaluate(async({n,success})=>{
    const raw=new TextDecoder('utf-8',{ignoreBOM:true}).decode(await disk.arrayBuffer());
    const written=success?sourceDisk.replace('Blue','West'):sourceDisk;
    return raw===written&&pageEdits.get(n).text===pageEdits.get(n).original.replace('Blue','水面')&&
      (success||pageEdits.get(0).text===pageEdits.get(0).original.replace('Blue','West'));
  },{n,success}));
  await k.press('Meta+z');await visible();
  assert.deepEqual(await p.evaluate(()=>[flow.cursor(),flow.cursor(true),active.field.selectionDirection,
    [...pageEdits.keys()],dirty]),[point('Blue'),point('Blue',4),'backward',success?[]:[0],!success]);
},{width:830,height:760});
console.log('Live save follows the offscreen caret through a successful rename or failed commit, including marked text and undo');
