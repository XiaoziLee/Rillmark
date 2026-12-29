import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.evaluate(()=>{
    loadFile({name:'文稿.md',text:'原文\r\n末尾'});draw(0);
    window.holdCopy=(phase,corrupt=false)=>{
      window.resumeCopy=null;
      const wait=key=>key===phase?new Promise(resolve=>window.resumeCopy=resolve):undefined;
      window.showSaveFilePicker=async()=>{
        const parts=[];
        let committed=false;
        return {name:'校验.md',async getFile(){
          if(!committed)return new File([],'校验.md',{lastModified:123});
          if(!window.didWait){window.didWait=true;await wait('verify')}
          const data=corrupt?[written.slice(0,written.size-1),'?']:[written];
          return new File(data,'校验.md',{lastModified:124});
        },async createWritable(){
          return {async write(blob){await wait('write');parts.push(blob)},
            async abort(){window.aborted=true},
            async close(){await wait('close');window.written=new Blob(parts);committed=true}};
        }};
      };
      window.written=null;window.didWait=false;window.aborted=false;
      void webCopy.save();
    };
  });
  const begin=async(phase,bad=false)=>{
    await p.evaluate(([key,bad])=>holdCopy(key,bad),[phase,bad]);
    await p.waitForFunction(()=>!!window.resumeCopy);
  };
  const finish=async()=>{
    await p.evaluate(()=>resumeCopy());
    await p.waitForFunction(()=>!webCopy.busy);
    return q('#toast').textContent();
  };
  const remains=async()=>{
    assert.ok(await p.evaluate(()=>webCopy.busy&&state.name==='文稿.md'&&!document.querySelector('dialog[open]')));
    assert.equal(await q('#web-copy').count(),1);
  };
  await begin('write');
  await q('#new').click();
  await remains();
  await q('#web-copy button').click();
  assert.match(await finish(),/取消/);
  assert.ok(await p.evaluate(()=>aborted&&!written&&!dirty));
  await begin('close');
  await p.evaluate(()=>webOpen(new File(['新文'],'另一篇.md')));
  await remains();
  assert.match(await q('#toast').textContent(),/提交或校验/);
  assert.ok(await q('#web-copy button').isHidden());
  await p.evaluate(()=>draw(0));await k.insertText('后写');
  assert.match(await finish(),/逐字节校验.*后续编辑/);
  assert.equal(await p.evaluate(()=>written.text()),'原文\r\n末尾');
  await begin('verify',true);
  await p.evaluate(()=>webOpen(new File(['x'.repeat(3*1024*1024)],'大稿.md')));
  await remains();
  await q('#new').click();await remains();
  assert.match(await finish(),/校验失败.*字节不符/);
  assert.equal(await p.evaluate(()=>serialized()),'后写原文\r\n末尾');
  assert.ok(await p.evaluate(()=>dirty));
  // A job can start after the stale discard prompt was shown.
  await q('#new').click();await q('dialog[open]').waitFor();
  await begin('verify');
  await q('dialog[open] button').last().click();
  await p.waitForFunction(()=>!document.querySelector('dialog')||document.querySelector('#toast').textContent.includes('提交或校验'));
  await remains();
  assert.match(await finish(),/逐字节校验.*原稿仍有未保存/);
  await q('#new').click();
  await q('dialog[open] button').last().click();
  await p.waitForFunction(()=>!dirty&&state.name==='未命名.md');
  assert.equal(await f.inputValue(),'');
});
console.log('Switching waits for Markdown copy verification, preserves errors, edits and explicit cancellation');
