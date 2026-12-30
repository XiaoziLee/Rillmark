import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const text='\ufeff| t | Velocity |\r\n| --- | ---: |\n| 2 | 🌊\\|岸 |\r\n| 3 | e\u0301cole |\r\n';
  await p.evaluate(text=>loadFile({name:'Cart.md',text}),text);
  await q('#paper th').last().click();
  const cell=q('.grid-editor input:focus');
  const expect=async(row,value,at)=>assert.deepEqual(await cell.evaluate(el=>[
    +el.dataset.row,+el.dataset.col,el.value,el.selectionStart,el.selectionEnd
  ]),[row,1,value,at,at]);
  const move=i=>cell.evaluate((el,i)=>el.setSelectionRange(i,i),i);
  await move(5);await k.press('ArrowDown');await expect(1,'🌊|岸',0);
  await move(2);await k.press('ArrowDown');await expect(2,'e\u0301cole',0);
  await k.press('ArrowUp');await expect(1,'🌊|岸',4);
  await k.press('ArrowUp');await expect(0,'Velocity',8);
  for(const modified of ['Shift+ArrowDown','Alt+ArrowDown']){
    await k.press(modified);
    assert.equal(await cell.getAttribute('data-row'),'0');
  }
  await cell.evaluate(el=>{
    el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    el.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));
    el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
  });
  assert.equal(await cell.getAttribute('data-row'),'0');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  await move(4);await k.press('ArrowDown');await k.insertText('浪');
  assert.equal(await p.evaluate(()=>serialized()),text.replace('🌊','浪🌊'));
  await k.press('Meta+z');await expect(1,'🌊|岸',0);
  await k.press('ArrowDown');await k.press('ArrowUp');await k.insertText('浪');
  assert.equal(await p.evaluate(()=>serialized()),text.replace('岸','岸浪'));
  await k.press('Meta+z');await expect(1,'🌊|岸',4);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  const repeated='| Heading | Velocity |\n| --- | --- |\n| North | abcdefghi |\n| South | X |\n| Last | abcdefghi |';
  await p.evaluate(text=>loadFile({name:'Rows.md',text}),repeated);
  await k.press('Meta+ArrowDown');await move(6);
  await k.press('ArrowUp');await expect(2,'X',1);
  await k.press('ArrowUp');await expect(1,'abcdefghi',9);
  await k.insertText('x');
  assert.equal(await p.evaluate(()=>serialized()),repeated.replace('abcdefghi','abcdefghix'));
  await k.press('Meta+z');await k.press('ArrowUp');await expect(0,'Velocity',8);
  await k.press('ArrowDown');await expect(1,'abcdefghi',0);
});
console.log('Mac table arrows keep the same column, skip partial graphemes and leave editing and composition intact');
