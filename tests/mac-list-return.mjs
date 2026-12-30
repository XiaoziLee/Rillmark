import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(12000);
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,pos=text.length)=>p.evaluate(({text,pos})=>{
    loadFile({name:'Notes.md',text});draw(pos);
  },{text,pos});
  const check=async(text,at=text.length,changed=true)=>assert.deepEqual(await p.evaluate(()=>{
    const el=active?.field;
    return [serialized(),active?.start+el?.selectionStart,active?.start+el?.selectionEnd,
      el===document.activeElement,dirty];
  }),[text,at,at,true,changed]);
  for(const [text,child,width,parent] of [
    ['- Parent\n  - Child🌙','  - ',2,'- '],
    ['- * 第一\n  * 第二','  * ',2,'- '],
    ['* * Brook','  * ',2,'* '],
    ['9. First\n   1. Second','   2. ',3,'10. '],
    ['10. First\n    1. Second','    2. ',4,'11. '],
    ['- [x] Parent\n  - [x] Child','  - [ ] ',2,'- [ ] '],
    ['- Parent\n  - Child\n    - Leaf','    - ',4,'  - ']
  ]){
    await open(text);await k.press('Enter');const first=text+'\n'+child;await check(first);
    await k.press('Enter');const second=text+'\n\n'+' '.repeat(width);await check(second);
    assert.equal(await q('.mac-list-follow .inline-caret').count(),1);
    await k.press('Meta+z');await check(first);
    await k.press('Meta+Shift+z');await check(second);
    assert.equal(await q('.mac-list-follow .inline-caret').count(),1);
    await k.insertText('补记🌱');await check(second+'补记🌱');
    assert.equal(await q('.mac-list-follow').textContent(),'补记🌱');
    await k.press('Enter');await k.insertText('旁注');
    await check(second+'补记🌱\n\n'+' '.repeat(width)+'旁注');
    await k.press('Escape');
    assert.equal(await q('li > p').filter({hasText:'旁注'}).count(),1);
    await open(text);await k.press('Enter');await k.press('Enter');await k.press('Enter');
    const third=text+'\n'+parent;await check(third);
    await k.press('Meta+z');await check(second);
    await k.press('Meta+Shift+z');await check(third);
    if(parent==='- '||parent==='* '){
      await k.press('Enter');await k.insertText('Outside');await check(text+'\n\nOutside');
      assert.equal(await f.inputValue(),'Outside');
    }
    await open(text);await k.press('Enter');await k.press('Enter');await k.press('Backspace');await check(text,text.length,false);
    await k.press('Meta+z');await check(second);
  }
  for(const prefix of ['> ','> > ']){
    const a=prefix+'- 父🌱\n'+prefix+'  - 子';
    await open(a);await k.press('Enter');await k.press('Enter');
    const note=a+'\n'+prefix.trimEnd()+'\n'+prefix+'  ';
    await check(note);
    await k.insertText('说明');await check(note+'说明');
    assert.equal(await q('blockquote li > .mac-list-follow').textContent(),'说明');
    await k.press('Meta+z');await check(note);
    await k.press('Enter');await check(a+'\n'+prefix+'- ');
    await k.press('Meta+z');await check(note);
  }
  const original='Intro\r\n\r\n- 甲🌱\r\n  - 乙\r\n\r\n尾段';
  const at=original.replaceAll('\r','').indexOf('乙')+1;
  await open(original,at);await k.press('Enter');await k.press('Enter');await k.insertText('正文');
  assert.equal(await p.evaluate(()=>serialized()),original.replace('乙','乙\r\n\r\n  正文'));
  for(let i=0;i<3;i++)await k.press('Meta+z');
  await check(original,at,false);
});
console.log('Mac nested returns visit child, parent paragraph, parent sibling and prose with exact history and quoted prefixes');
