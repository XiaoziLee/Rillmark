import {smartTab} from './helpers/smart-tab.mjs';
import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const ready=async()=>{await p.reload();await q('body[data-ready]').waitFor()};
  const open=(text,at)=>p.evaluate(({text,at})=>{
    loadFile({name:'光线.md',text});draw(at);window.originalField=active.field;
  },{text,at});
  const check=async(value,i,changed=false)=>{
    assert.deepEqual(await f.evaluate(t=>[serialized(),active.start+t.selectionStart,active.start+t.selectionEnd,dirty]),
      [value,i,i,changed],value);
  };
  await open('**word**',3);await k.press('Tab');await check('**w    ord**',7,true);
  await p.addInitScript(smartTab);
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await ready();
  for(const [text,needle,word] of [
    ['路过 **太阳**。','太','**太阳**'],
    ['## 今日 <u>光线</u>','线','<u>光线</u>'],
    ['> 查 [文档](#标题) 后','档','[文档](#标题)'],
    ['> 查 [文档](#标题) 后','题','[文档](#标题)'],
    ['**a _b_ c**','b','_b_'],
    ['🌔 ~~旧图~~ 🪐','图','~~旧图~~'],
    ['用 \x60**星**\x60 标注','星','\x60**星**\x60'],
    ['速度 $v^2$。','2','$v^2$'],
    ['保留 \\(a_b\\) 两端。','b','\\(a_b\\)'],
    ['- 前\n- [ ] 核对\n  读 **原始值**。','始','**原始值**'],
    ['见 [插图][图一]。\n\n[图一]: ./a.jpg','插','[插图][图一]'],
  ]){
    for(const back of [false,true]){
      await open(text,text.indexOf(needle));
      await k.press(back?'Shift+Tab':'Tab');
      const at=text.indexOf(word)+(back?0:word.length);
      await check(text,at);
      assert.ok(await p.evaluate(()=>active.field===originalField&&document.activeElement===originalField));
      assert.equal(await q('.inline-preview').count(),0);
      await k.insertText('甲');await check(text.slice(0,at)+'甲'+text.slice(at),at+1,true);
      await k.press('Meta+z');await check(text,at);
    }
  }
  const nested='🌄 **早 _晨_ 好**。';
  for(const back of [false,true]){
    await open(nested,nested.indexOf('晨'));
    const key=back?'Shift+Tab':'Tab';
    await k.press(key);await check(nested,back?nested.indexOf('_'):nested.lastIndexOf('_')+1);
    assert.equal(await q('.inline-sheet .inline-mark').count(),2);
    await k.press(key);await check(nested,back?nested.indexOf('*'):nested.indexOf('。'));
    assert.equal(await q('.inline-sheet .inline-mark').count(),0);
  }
  const list='- 昨天\n- **今天**';
  await open(list,list.indexOf('天**'));await k.press('Tab');await check(list,list.length);
  await k.press('Tab');await check(list.replace('- **','  - **'),list.length+2,true);
  await k.press('Meta+z');await check(list,list.length);
  await open('普通',1);await k.press('Tab');await check('普    通',5,true);
  await open('**光线**',3);
  await f.dispatchEvent('compositionstart');await k.press('Tab');await f.dispatchEvent('compositionend');
  await check('**光线**',3);
  await k.press('Meta+,');await q('#preferences input').first().fill('退出行内格式');
  assert.equal(await q('#tab-formats').getAttribute('aria-pressed'),'true');
  await q('#tab-formats').click();await q('#pref-done').click();await ready();
  await open('**字**',2);await k.press('Tab');await check('**\t字**',3,true);
});
console.log('Mac Tab leaves one style, formula or link in either direction before list indentation');
