import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=async(text='')=>p.evaluate(text=>loadFile({name:'River.md',text}),text);
  const raw=()=>p.evaluate(()=>serialized());
  const child=q('#paper .mac-structured ul ul > li');
  const at=()=>f.evaluate(el=>el.selectionStart);
  for(const prefix of ['* * ','- - ','+ + ','- * ','* + ']){
    const next='  '+prefix.slice(2);
    await open();await f.focus();
    await k.type(prefix.slice(0,-1));assert.equal(await child.count(),0);
    await k.press('Space');assert.equal(await child.count(),1);
    assert.equal(await at(),4);
    await k.press('Backspace');assert.equal(await raw(),prefix.slice(0,2));
    await k.press('Meta+z');assert.equal(await raw(),prefix);assert.equal(await at(),4);
    await k.insertText('溪🌙');await k.press('Enter');await k.insertText('岸');
    const content=prefix+'溪🌙\n'+next+'岸';
    assert.equal(await raw(),content);assert.deepEqual(await child.allTextContents(),['溪🌙','岸']);
    await k.press('Meta+ArrowLeft');await k.press('ArrowLeft');assert.equal(await at(),7);
    await k.press('ArrowRight');assert.equal(await at(),12);
    await k.press('Escape');assert.equal(await raw(),content);
    assert.deepEqual(await q('#paper ul ul li').allTextContents(),['溪🌙','岸']);
    await q('#paper ul ul li').first().click();
    await k.press('Meta+ArrowLeft');assert.equal(await at(),4);
    await k.press('Backspace');assert.equal(await raw(),prefix.slice(0,2)+content.slice(4));
    await k.press('Meta+z');assert.equal(await raw(),content);
  }
  for(const mark of ['*','-','+']){
    const markers=mark+' '+mark+' '+mark;
    await open();await f.focus();await k.insertText('River');await k.press('Enter');
    await k.type(markers);assert.deepEqual(await child.allTextContents(),[mark]);
    await k.press('Enter');const continued='River\n\n'+markers.slice(0,-1)+'\\'+mark+'\n  '+mark+' ';
    assert.equal(await raw(),continued);
    assert.deepEqual(await child.allTextContents(),[mark,'']);
    await k.press('Meta+z');assert.equal(await raw(),'River\n\n'+markers);
    await k.press('Meta+Shift+z');assert.equal(await raw(),continued);
    await k.insertText('Leaf');assert.equal(await raw(),continued+'Leaf');
    assert.deepEqual(await child.allTextContents(),[mark,'Leaf']);
    await k.press('Escape');
    const copy=await raw();await open(copy);
    assert.equal(await q('#paper hr').count(),0);
    assert.deepEqual(await q('#paper ul ul li').allTextContents(),[mark,'Leaf']);
    assert.deepEqual(await p.evaluate(()=>[dirty,serialized()]),[false,copy]);
    if(mark==='+')continue;
    // A source file or a whole divider inserted at once keeps its meaning.
    const file='Before\r\n\r\n'+markers+'\r\n\r\nAfter';
    await open(file);assert.equal(await q('#paper hr').count(),1);assert.equal(await raw(),file);
    await open();await f.focus();await k.insertText(markers);await k.press('Enter');await k.insertText('Leaf');
    assert.equal(await raw(),markers+'\n\nLeaf');assert.equal(await q('#paper hr').count(),1);
  }
  await open('- * First');await q('#paper ul ul li').click();await k.press('Meta+ArrowRight');
  await k.press('Shift+Enter');await k.insertText('Note');await k.press('Enter');await k.insertText('Second');
  assert.equal(await raw(),'- * First\n    Note\n  * Second');
  await open();await f.focus();await k.type('* * ');await k.press('Enter');assert.equal(await raw(),'* ');
  await open();await f.focus();await k.press('Meta+/');await k.type('* * *');
  assert.equal(await raw(),'* * *');assert.equal(await child.count(),0);
  await k.press('Meta+/');await k.press('Escape');assert.equal(await q('#paper hr').count(),1);
});
console.log('Mac compact list children keep caret and sibling offsets, distinguishing typed literals from existing rules');
