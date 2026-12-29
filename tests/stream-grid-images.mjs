import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {saved,setup,source} from './helpers/long-rows.mjs';

const text='\ufeff'+source.replace('v17 | t17','左\\|中🌙 | 尾\\|端');
await test(async(p,k,f,q)=>{
  await setup(p,text);
  const input=q('.table-fragment input:focus');
  const open=async()=>{
    // The previous dialog is removed in the asynchronous close event.
    await q('#image-address').waitFor({state:'detached'});
    await p.evaluate(()=>{
      atData(17);
      active.fragmentCell.input.setSelectionRange(2,3,'backward');
      // A synthetic click never reads the system clipboard.
      $('#insert-image-link').click();
    });
    await q('#image-address [name=path]').fill('./甲 乙.png');
    assert.equal(await q('#image-address [name=alt]').inputValue(),'中');
  };
  await open();
  await k.press('Escape');
  assert.deepEqual(await input.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]),[2,3,'backward']);
  await open();
  await p.evaluate(()=>active.fragmentCell.input.setSelectionRange(0,0));
  await q('#image-address [type=submit]').click();
  assert.equal(await p.evaluate(()=>dirty),false);
  await open();
  await q('#image-address [name=alt]').fill('甲|乙');
  await q('#image-address [type=submit]').click();
  const value='左|![甲|乙](./甲%20乙.png)';
  assert.equal(await input.inputValue(),value+'🌙');
  assert.deepEqual(await input.evaluate(el=>[el.selectionStart,el.selectionEnd]),[value.length,value.length]);
  await p.evaluate(()=>executeEditorCommand('undo'));
  await p.waitForFunction(()=>!dirty);
  await k.press('Control+y');
  await p.waitForFunction(()=>dirty);
  await saved(p,q,text.replace('中','![甲\\|乙](./甲%20乙.png)'));
});

await test(async(p,k,f,q)=>{
  await setup(p,text);
  await p.evaluate(()=>atData(17));
  const input=q('.table-fragment input:focus');
  const url=await p.evaluate(()=>{
    const c=document.createElement('canvas');c.width=c.height=2;
    return c.toDataURL();
  });
  const file={name:'星|月.png',mimeType:'image/png',buffer:Buffer.from(url.split(',')[1],'base64')};
  // A file chooser may return after the user moved the caret.
  // Cancel the native picker UI before staging its delayed change event.
  // This also avoids a browser-generated cancel from a dismissed chooser.
  await p.evaluate(()=>{
    $('#image-files').addEventListener('click',e=>e.preventDefault(),{once:true});
    executeEditorCommand('insert-image');
  });
  await input.evaluate(el=>el.setSelectionRange(2,3));
  await q('#image-files').setInputFiles(file);
  await p.waitForFunction(()=>$('#toast').textContent.includes('位置'));
  assert.equal(await p.evaluate(()=>dirty),false);
  await q('#image-files').setInputFiles({...file,name:'a'.repeat(4200)+'.png'});
  await p.waitForFunction(()=>$('#toast').textContent.includes('4096'));
  assert.equal(await p.evaluate(()=>dirty),false);
  const choose=p.waitForEvent('filechooser');
  await q('#insert-image').click();
  await (await choose).setFiles(file);
  await p.waitForFunction(()=>dirty);
  const markdown='![星|月]('+url+')';
  assert.equal(await input.inputValue(),'左|'+markdown+'🌙');
  assert.equal(await input.evaluate(el=>el.selectionStart),2+markdown.length);
  // Feed only an in-memory test image, with no system clipboard access.
  await input.evaluate((el,url)=>{
    const bytes=Uint8Array.from(atob(url.split(',')[1]),c=>c.charCodeAt(0));
    const transfer=new DataTransfer();
    transfer.items.add(new File([bytes],'粘贴.png',{type:'image/png'}));
    const event=new Event('paste',{bubbles:true,cancelable:true});
    Object.defineProperty(event,'clipboardData',{value:transfer});
    el.dispatchEvent(event);
    if(!event.defaultPrevented)throw Error('Expected image paste in cell');
  },url);
  const pasted='![粘贴]('+url+')';
  await p.waitForFunction(()=>active?.fragmentCell?.input.value.includes('![粘贴]'));
  assert.equal(await input.inputValue(),'左|'+markdown+pasted+'🌙');
  await k.press('Escape');
  await p.waitForFunction(()=>paper.querySelector('td img')?.naturalWidth>0);
  await saved(p,q,text.replace('中',markdown.replace('|','\\|')+pasted));
});
console.log('Fragment cell pictures preserve selections, escaped pipes, adjacent source and mixed line endings');
