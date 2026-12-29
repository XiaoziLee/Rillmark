import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const open=p.waitForEvent('filechooser');
  await q('#open').click();
  const prefix='x\n\n'.repeat(21842),line='alpha boundary omega';
  const text=prefix+line+'\r\nnext line\r\n\r\n'+'normal text\n\n'.repeat(180000);
  await (await open).setFiles({name:'边界.md',mimeType:'text/plain',buffer:Buffer.from(text)});
  await q('.flow-run').first().waitFor();
  await p.evaluate(()=>flow.jump({page:0,offset:65534}));
  await k.press('Control+e');
  const selected=()=>f.evaluate(node=>node.value.slice(node.selectionStart,node.selectionEnd));
  await p.waitForFunction(()=>document.querySelector('textarea')?.value.includes('boundary'));
  assert.equal(await selected(),'boundary');
  await p.evaluate(()=>editCommands.execute('delete','word'));
  await p.waitForFunction(()=>state.text.includes('alpha omega'));
  assert.equal(await p.evaluate(()=>pageEdits.size),2);
  await k.press('Control+End');
  await p.waitForFunction(()=>flow.cursor().page===flow.store.total-1);
  await k.press('Control+z');
  await p.waitForFunction(()=>state.text.includes('alpha boundary omega'));
  assert.equal(await selected(),'boundary');
  assert.equal(await p.evaluate(()=>pageEdits.size),0);
  await k.press('Control+Shift+l');
  assert.equal(await selected(),line);
  await k.press('Control+Alt+ArrowDown');
  await p.waitForFunction(()=>state.text.includes('next line\nalpha boundary omega'));
  assert.equal(await selected(),line);
  await k.press('Control+z');
  assert.equal(await selected(),line);
  assert.equal(await p.evaluate(()=>pageEdits.size),0);
  await k.press('Control+y');
  await p.waitForFunction(()=>state.text.includes('next line\nalpha boundary omega'));
  assert.equal(await selected(),line);
});

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.requests=[];
    window.ipc={postMessage:raw=>requests.push(JSON.parse(raw))};
  });
  await p.reload();
  await p.waitForSelector('body[data-ready]');
  const first={type:'opened',documentId:7,name:'大.md',text:'z'.repeat(65536),
    page:0,offset:0,next:65536,size:4000000,large:true};
  await p.evaluate(info=>rillNative(info),first);
  await k.press('Control+Home');
  await f.waitFor();
  await p.evaluate(()=>{
    active.field.setSelectionRange(1,1);
    void editCommands.execute('delete','line');
  });
  const req=await p.evaluate(()=>requests.filter(m=>m.op==='readWindow').at(-1));
  assert.equal(req.first,1);
  assert.equal(req.count,1);
  await k.insertText('保留');
  await p.evaluate(req=>rillNative({type:'windowData',id:req.id,documentId:7,
    pages:[{page:1,text:'end\n\nnext',offset:65536,next:65545}]}),req);
  assert.equal(await p.evaluate(()=>state.text),'z保留'+first.text.slice(1));
  assert.equal(await p.evaluate(()=>pageEdits.size),1);
});
console.log('Boundary word and line edits, selection-aware cross-page undo and stale read cancellation OK');
