import assert from 'node:assert/strict';
import {test} from './browser.mjs';

for(const large of [false,true])await test(async(p,k,f,q)=>{
  const line='开头 **重点** 和 **新词*',after='\n\n# 紧随段落\n\n';
  await p.evaluate(async({large,line,after})=>{
    const text=line+after;
    if(large)await webOpen(new File([text,'其他段落\n\n'.repeat(180000)],'长稿.md'));
    else loadFile({name:'短稿.md',text});
    draw(line.length);
  },{large,line,after});
  const sheet=q('.inline-sheet'),marks=q('.inline-mark');
  await k.insertText('*');
  assert.equal(await q('.inline-sheet.typeset strong').count(),2);
  assert.equal(await marks.count(),0);
  assert.equal(await sheet.textContent(),'开头 重点 和 新词');
  assert.ok(await p.evaluate(()=>document.activeElement===active.field));
  await k.press('ArrowLeft');
  await p.waitForFunction(()=>document.querySelectorAll('.inline-mark').length===2);
  assert.equal(await sheet.textContent(),'开头 重点 和 **新词**');
  await k.press('ArrowRight');
  await p.waitForFunction(()=>document.querySelector('.inline-sheet.typeset'));
  assert.equal(await marks.count(),0);
  const end=await sheet.locator('strong').last().boundingBox();
  await p.mouse.click(end.x+end.width+32,end.y+end.height/2);
  assert.equal(await f.evaluate(el=>el.selectionStart),line.length+1);

  // Click in the collapsed word, where the raw textarea has a different
  // horizontal offset. The first word must remain folded throughout.
  const [x,y]=await sheet.locator('strong').last().evaluate(node=>{
    const r=new Range();r.setStart(node.firstChild,1);r.setEnd(node.firstChild,2);
    const box=r.getBoundingClientRect();return [box.left+1,box.top+box.height/2];
  });
  await p.mouse.click(x,y);
  assert.equal(await f.evaluate(el=>el.selectionStart),line.indexOf('词'));
  await k.insertText('内容');
  assert.equal(await f.inputValue(),line.replace('新词','新内容词')+'*');
  await k.press('Control+z');
  await p.waitForFunction(text=>active?.field?.value===text,line+'*');
  await k.press('Control+z');
  await p.waitForFunction(text=>active?.field?.value===text&&!dirty,line);
  await k.press('Control+y');
  await p.waitForFunction(text=>active?.field?.value===text,line+'*');
  // Keep the IME assertion independent of platform Home/End defaults.
  // Real End key events at the same boundary are in stream-edge-keys.
  await f.evaluate(el=>el.setSelectionRange(el.value.length,el.value.length));
  await p.waitForFunction(()=>document.querySelector('.inline-sheet.typeset'));
  await f.dispatchEvent('compositionstart');
  assert.equal(await sheet.count(),0);
  await f.dispatchEvent('compositionend');
  await sheet.waitFor();
  assert.ok(await p.evaluate(t=>state.text.startsWith(t),line+'*'+after));
  if(p.context().browser().browserType().name()==='chromium'){
    const client=await p.context().newCDPSession(p);
    await client.send('Input.imeSetComposition',{text:'zhong',selectionStart:5,selectionEnd:5});
    assert.ok(await p.evaluate(t=>composing&&state.text.startsWith(t),line+'*'+after));
    assert.equal(await sheet.count(),0);
    await client.send('Input.insertText',{text:'中'});
    await p.waitForFunction(()=>!composing&&document.querySelector('.inline-sheet.typeset'));
    assert.equal(await f.inputValue(),line+'*中');
    await k.press('Control+z');
    await p.waitForFunction(t=>active?.field?.value===t,line+'*');
  }
});
