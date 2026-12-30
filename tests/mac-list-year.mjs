import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const load=(text,at)=>p.evaluate(({text,at})=>{
    loadFile({name:'气象站.md',text});if(at!=null)draw(at);
  },{text,at});
  const check=async(text,pos,changed=true)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),active.start+el.selectionStart,active.start+el.selectionEnd,
    document.activeElement===el,dirty]),[text,pos,pos,true,changed]);
  for(const quote of ['','> ']){
    for(const [item,pad,year,next] of [
      ['- [ ] 雨量🌱','  ','2026. 开始','- [ ] '],
      ['10. 水位','    ','9. 读数','11. '],
      ['- 出发','  ','0) 备忘','- ']
    ]){
      const first=quote+item,indent='\n'+quote+pad,second=first+indent,original=second+year;
      await load(original);
      assert.equal(await q('li').count(),1);assert.ok((await q('li').textContent()).includes(year));
      await p.evaluate(at=>draw(at),second.length);
      assert.equal(await q('.mac-list-soft').textContent(),year);
      await check(original,second.length,false);
      await k.press('Backspace');await check(first+year,first.length);
      await k.press('Meta+z');await check(original,second.length,false);
      await load(original,first.length);
      await k.press('Delete');await check(first+year,first.length);
      await k.press('Meta+z');await check(original,first.length,false);
      await load(original,original.length);
      if(item.startsWith('- [ ]')){
        await k.press('Control+x');await check(original.replace('[ ]','[x]'),original.length);
        await k.press('Meta+z');await check(original,original.length,false);
      }
      await k.press('Shift+Enter');await check(original+indent,original.length+indent.length);
      await k.press('Meta+z');await check(original,original.length,false);
      await k.press('Enter');
      const sibling=original+'\n'+quote+next;
      await check(sibling,sibling.length);
      await k.insertText('下一项');await check(sibling+'下一项',sibling.length+3);
      await k.press('Escape');
      assert.equal(await q('li').count(),2);assert.ok((await q('li').first().textContent()).includes(year));
    }
  }
  const child='- 检测\n\n  9. 读数';
  await load(child,child.length);
  assert.equal(await q('.mac-structured ol[start="9"]').count(),1);
  await k.press('Enter');await check(child+'\n  10. ',child.length+7);
});
console.log('A year on a soft line stays literal when joining, undoing, checking and continuing the parent');
