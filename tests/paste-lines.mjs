import {test,browserType} from './browser.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const lines='## 副标题\r\n\r\n**甲**🪐乙\r第三行\n\n'.repeat(48);
const normalized=lines.replace(/\r\n?/g,'\n');
await test(async(p,k,f,q)=>{
  const simulated=(opts={})=>f.evaluate((field,{lines,opts})=>{
    const event=new InputEvent('beforeinput',{inputType:'insertFromPaste',
      data:lines,bubbles:true,cancelable:true,...opts});
    field.dispatchEvent(event);
    return event.defaultPrevented;
  },{lines,opts});
  await f.fill('前替换后');
  await f.evaluate(field=>{
    field.setSelectionRange(1,3,'backward');
    window.changed=0;
    field.addEventListener('input',()=>changed++);
  });
  for(const opts of [{isComposing:true},{cancelable:false},{inputType:'insertCompositionText'},
     {data:'甲'.repeat(800)},{data:'\n短句'}]){
    assert.equal(await simulated(opts),false);
  }
  assert.equal(await simulated(),true);
  assert.deepEqual(await p.evaluate(()=>[changed,state.text,selection()]),
    [1,'前'+normalized+'后',[1+normalized.length,1+normalized.length]]);
  await k.press('Control+z');
  assert.deepEqual(await f.evaluate(n=>[n.value,n.selectionStart,n.selectionEnd,n.selectionDirection]),
    ['前替换后',1,3,'backward']);
  await k.press('Control+Shift+z');
  assert.equal(await p.evaluate(()=>state.text),'前'+normalized+'后');
  await k.press('Control+z');await f.evaluate(n=>n.setSelectionRange(4,4));
  await k.insertText('A');
  assert.equal(await simulated(),true);
  await k.press('Control+z');
  assert.equal(await p.evaluate(()=>state.text),'前替换后A');
  if(browserType.name()==='chromium'){
    const many='### 标题\n\n内容\n\n'.repeat(550);
    await f.evaluate(n=>{window.countInputs=0;n.addEventListener('input',()=>countInputs++)});
    await f.fill(many);
    assert.deepEqual(await p.evaluate(()=>[countInputs,state.text.length]),[1,many.length]);
    await k.press('Escape');assert.equal(await q('#paper h3').count(),550);
  }
});
await test(async(p,k,f,q)=>{
  const original='\ufeff甲\r\n\r\n'+'填充段落\r\n\r\n'.repeat(134000);
  const pick=p.waitForEvent('filechooser');
  await q('#open').click();
  await (await pick).setFiles({name:'长文.md',mimeType:'text/markdown',buffer:Buffer.from(original)});
  await q('#paper.continuous .flow-run').first().waitFor();
  await k.press('Control+Home');
  await p.waitForFunction(()=>document.querySelector('#paper textarea:focus'));
  const insert='乙🪐\n\n行文\n\n'.repeat(128);
  await k.insertText(insert);
  const save=async expected=>{
    const done=p.waitForEvent('download');await q('#save').click();
    assert.ok((await readFile(await (await done).path())).equals(Buffer.from(expected)));
  };
  await save(original.replace('甲',insert.replaceAll('\n','\r\n')+'甲'));
  await k.press('Control+z');await save(original);
});
